import hashlib
import json
import subprocess
import sys

import numpy as np
import pytest
from numpy.testing import assert_allclose

from scripts.export_simulator_reference import (
    ANGLES,
    CONTROLLED,
    CPU_MODULES,
    DEFAULT_OUTPUT,
    FIXED_GATES,
    ROOT,
    ROTATIONS,
    build_reference,
    dump,
)

from .oracle import ATOL, dense_operator


def amplitudes(record):
    return np.array(record["real"]) + 1j * np.array(record["imag"])


def operator(num_qubits, operation):
    name, target, control, angle = operation
    return dense_operator(num_qubits, name, target, control=control, angle=angle)


def assert_state(record, expected):
    actual = amplitudes(record)
    assert actual.shape == expected.shape
    assert_allclose(actual, expected, atol=ATOL, rtol=0)
    assert_allclose(record["probabilities"], np.abs(expected) ** 2, atol=ATOL, rtol=0)
    assert_allclose(np.vdot(actual, actual), 1, atol=ATOL, rtol=0)


@pytest.fixture(scope="module")
def committed():
    return json.loads(DEFAULT_OUTPUT.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def regenerated():
    # round-trip through the writer so both sides have the same json types.
    return json.loads(dump(build_reference()))


def test_committed_states_match_regenerated_cpu_run(committed, regenerated):
    assert committed.keys() == regenerated.keys()
    for section in ("initial_states", "gate_cases", "circuit_cases"):
        assert len(committed[section]) == len(regenerated[section]) > 0
    for old, new in zip(committed["initial_states"], regenerated["initial_states"], strict=True):
        assert old["num_qubits"] == new["num_qubits"]
        assert_allclose(amplitudes(old), amplitudes(new), atol=ATOL, rtol=0)
    for old, new in zip(committed["gate_cases"], regenerated["gate_cases"], strict=True):
        assert (old["num_qubits"], old["operation"]) == (new["num_qubits"], new["operation"])
        for field in ("real", "imag", "probabilities"):
            assert_allclose(old["state"][field], new["state"][field], atol=ATOL, rtol=0)
    for old, new in zip(committed["circuit_cases"], regenerated["circuit_cases"], strict=True):
        for field in ("id", "num_qubits", "operations", "steps"):
            assert old[field] == new[field]
        for old_state, new_state in zip(old["states"], new["states"], strict=True):
            for field in ("real", "imag", "probabilities"):
                assert_allclose(old_state[field], new_state[field], atol=ATOL, rtol=0)


def test_metadata_and_source_hashes_match_checkout(committed, regenerated):
    # python and numpy versions are provenance and may differ from this run.
    versions = {"python_version", "numpy_version"}
    old, new = committed["metadata"], regenerated["metadata"]
    assert old.keys() == new.keys() and versions < old.keys()
    for field in old.keys() - versions:
        assert old[field] == new[field], f"stale {field}: rerun the reference exporter"
    assert old["backend"] == "numpy_cpu"
    assert old["precision"] == "complex128"
    assert "q0 is least significant" in old["bit_order"]
    assert len(old["source_sha256"]) == len(CPU_MODULES) + 1
    for path, digest in old["source_sha256"].items():
        assert hashlib.sha256((ROOT / path).read_bytes()).hexdigest() == digest


def test_gate_cases_are_complete_and_match_dense_operators(committed):
    initial = {item["num_qubits"]: amplitudes(item) for item in committed["initial_states"]}
    assert sorted(initial) == [1, 2, 3, 4]
    for num_qubits, state in initial.items():
        assert state.size == 1 << num_qubits
        assert_allclose(np.vdot(state, state), 1, atol=ATOL, rtol=0)
        # distinct, nonzero amplitudes so a wrong index or phase cannot cancel out.
        assert np.abs(state).min() > 1e-3
        assert np.unique(state).size == state.size
    expected = {(n, name, t, None, None) for n in initial for name in FIXED_GATES for t in range(n)}
    expected |= {
        (n, name, t, None, angle)
        for n in initial
        for name in ROTATIONS
        for t in range(n)
        for angle in ANGLES
    }
    expected |= {
        (n, name, t, c, None)
        for n in initial
        for name in CONTROLLED
        for t in range(n)
        for c in range(n)
        if c != t
    }
    cases = committed["gate_cases"]
    assert {(case["num_qubits"], *case["operation"]) for case in cases} == expected
    assert len(cases) == len(expected) == 400
    for case in cases:
        matrix = operator(case["num_qubits"], case["operation"])
        assert_state(case["state"], matrix @ initial[case["num_qubits"]])


def test_circuit_cases_match_dense_operators(committed):
    cases = committed["circuit_cases"]
    assert len({case["id"] for case in cases}) == len(cases) == 41
    used = set()
    for case in cases:
        num_qubits, last = case["num_qubits"], len(case["operations"])
        long = case["id"].startswith("long")
        assert case["steps"] == ([last] if long else list(range(last + 1)))
        assert last == {"long": 128, "short": 16}.get(case["id"].split("-")[0], num_qubits)
        recorded = dict(zip(case["steps"], case["states"], strict=True))
        state = np.zeros(1 << num_qubits, dtype=np.complex128)
        state[0] = 1
        for step in range(last + 1):
            if step:
                gate = case["operations"][step - 1]
                used.add(gate[0])
                state = operator(num_qubits, gate) @ state
            if step in recorded:
                assert_state(recorded[step], state)
        if case["id"] == "bell" or case["id"].startswith("ghz"):
            entangled = np.zeros(1 << num_qubits)
            entangled[[0, -1]] = 1 / np.sqrt(2)
            assert_state(recorded[last], entangled)
    assert used == {*FIXED_GATES, *ROTATIONS, *CONTROLLED}


def test_file_is_small_finite_and_free_of_gpu_imports(tmp_path):
    raw = DEFAULT_OUTPUT.read_bytes()
    assert len(raw) < 1_500_000
    assert b"NaN" not in raw and b"Infinity" not in raw
    output = tmp_path / "reference.json"
    code = (
        "import sys; from pathlib import Path; "
        "from scripts.export_simulator_reference import export; "
        "export(Path(sys.argv[1])); first = Path(sys.argv[1]).read_bytes(); "
        "export(Path(sys.argv[1])); assert Path(sys.argv[1]).read_bytes() == first; "
        "assert not any(n.split('.')[0] in ('torch', 'triton') for n in sys.modules)"
    )
    subprocess.run([sys.executable, "-c", code, str(output)], cwd=ROOT, check=True)
