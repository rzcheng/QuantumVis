import copy
import json
import math
import subprocess
import sys

import numpy as np
import pytest

from quantumvis import Circuit, CPUSimulator, Gate
from scripts.check_browser_simulator import (
    Report,
    bloch_vector,
    check_bloch,
    check_document,
    main,
)

from .oracle import dense_operator

BELL = [["H", 0, None, None], ["CX", 1, 0, None]]
MIXED = [
    ["H", 0, None, None],
    ["T", 0, None, None],
    ["RY", 1, None, 0.7],
    ["CX", 2, 0, None],
    ["RZ", 2, None, -1.3],
    ["CZ", 1, 2, None],
    ["RX", 0, None, 2.1],
]


def oracle_states(num_qubits, operations):
    # dense matrices, independent of the simulator the comparator runs.
    state = np.zeros(1 << num_qubits, dtype=complex)
    state[0] = 1
    states = [state]
    for name, target, control, angle in operations:
        state = dense_operator(num_qubits, name, target, control=control, angle=angle) @ state
        states.append(state)
    return states


def states_document():
    circuits = [("bell", 2, BELL), ("mixed", 3, MIXED), ("empty", 1, [])]
    return {
        "schema_version": 1,
        "kind": "states",
        "source": "test",
        "seed": "7",
        "cases": [
            {
                "id": name,
                "num_qubits": num_qubits,
                "operations": copy.deepcopy(operations),
                "states": [
                    {"step": step, "real": state.real.tolist(), "imag": state.imag.tolist()}
                    for step, state in enumerate(oracle_states(num_qubits, operations))
                ],
            }
            for name, num_qubits, operations in circuits
        ],
    }


def page_document():
    """what the page shows for h, s, z on one qubit, written out by hand."""
    zero = "0.000000 + 0.000000i"
    half = "0.707107 + 0.000000i"
    shown = [
        (["1.000000 + 0.000000i", "1.000000", "0.0000π"], [zero, "0.000000", "–undefined"], "z 1"),
        ([half, "0.500000", "0.0000π"], [half, "0.500000", "0.0000π"], "x 1"),
        ([half, "0.500000", "0.0000π"], ["0.000000 + 0.707107i", "0.500000", "0.5000π"], "y 1"),
        ([half, "0.500000", "0.0000π"], ["0.000000 − 0.707107i", "0.500000", "−0.5000π"], "y −1"),
    ]

    def bloch(axis):
        name, value = axis.split()
        parts = [f"{key} {value + '.000' if key == name else '0.000'}" for key in "xyz"]
        return f"Bloch sphere for q0: {', '.join(parts)}, length 1.000"

    return {
        "schema_version": 1,
        "kind": "page",
        "source": "test",
        "seed": "7",
        "cases": [
            {
                "id": "phases",
                "num_qubits": 1,
                "operations": [[name, 0, None, None] for name in ("H", "S", "Z")],
                "states": [
                    {
                        "step": step,
                        "rows": [["|0⟩", *low], ["|1⟩", *high]],
                        "total": "1.000000",
                        "bloch": [bloch(axis)],
                    }
                    for step, (low, high, axis) in enumerate(shown)
                ],
            }
        ],
    }


def problems(document, *, cases=3, states=12):
    return check_document(document, cases=cases, states=states).problems


def page_problems(document):
    return problems(document, cases=1, states=4)


def run(tmp_path, document, *, cases=3, states=12):
    path = tmp_path / "export.json"
    path.write_text(json.dumps(document), encoding="utf-8")
    return main([str(path), "--cases", str(cases), "--states", str(states)])


def test_matching_states_pass_and_report_counts(tmp_path, capsys):
    report = check_document(states_document(), cases=3, states=12)
    assert report.problems == []
    # 3 bell states of 4, 8 mixed states of 8, and 1 state of 2 amplitudes.
    assert (report.cases, report.states, report.values) == (3, 12, 78)
    assert report.max_deviation < 1e-14
    assert run(tmp_path, states_document()) == 0
    output = capsys.readouterr().out
    assert "test (seed 7): 3 cases, 12 states, 78 values, max deviation" in output
    assert output.endswith("\nOK\n")


def test_tolerance_is_absolute_1e_12():
    document = states_document()
    real = document["cases"][0]["states"][0]["real"]
    real[1] = 0.9e-12
    assert problems(document) == []
    real[1] = 1.1e-12
    (problem,) = problems(document)
    assert "bell (2 qubits) step 0 |01⟩" in problem
    # no relative allowance for large amplitudes either.
    real[1] = 0.0
    real[0] = 1 + 2e-12
    assert len(problems(document)) == 1


def test_global_phase_is_not_removed(tmp_path, capsys):
    document = states_document()
    state = document["cases"][0]["states"][2]
    state["real"], state["imag"] = state["imag"], state["real"]
    assert len(problems(document)) == 2
    assert run(tmp_path, document) == 1
    output = capsys.readouterr().out
    assert "FAILED: 2 problems" in output
    assert json.dumps(BELL) in output
    assert not output.endswith("OK\n")


@pytest.mark.parametrize(
    "operations",
    [
        [["H", 0, None, None], ["CX", 0, 1, None]],
        [["H", 1, None, None], ["CX", 1, 0, None]],
        [["RY", 0, None, math.pi / 2 + 1e-9], ["CX", 1, 0, None]],
    ],
)
def test_states_from_another_circuit_fail(operations):
    document = states_document()
    document["cases"][0]["operations"] = operations
    assert problems(document)


@pytest.mark.parametrize("value", [None, math.nan, math.inf, "0.0", True])
def test_non_finite_or_non_numeric_values_fail(tmp_path, value):
    document = states_document()
    document["cases"][1]["states"][3]["imag"][5] = value
    assert "imag must hold 8 finite numbers" in problems(document)[0]
    assert run(tmp_path, document) == 1


def drop_case(document):
    document["cases"].pop()


def drop_last_step(document):
    document["cases"][0]["states"].pop()


def drop_middle_step(document):
    document["cases"][0]["states"].pop(1)


def drop_amplitude(document):
    document["cases"][0]["states"][0]["real"].pop()


def drop_operation_and_step(document):
    document["cases"][0]["states"].pop()
    document["cases"][0]["operations"].pop()


def duplicate_case(document):
    document["cases"][2] = copy.deepcopy(document["cases"][0])


def drop_all(document):
    document["cases"].clear()


@pytest.mark.parametrize(
    "damage",
    [
        drop_case,
        drop_last_step,
        drop_middle_step,
        drop_amplitude,
        drop_operation_and_step,
        duplicate_case,
        drop_all,
    ],
)
def test_missing_or_repeated_output_fails(tmp_path, damage):
    document = states_document()
    damage(document)
    assert problems(document)
    assert run(tmp_path, document) == 1


@pytest.mark.parametrize("counts", [(2, 12), (4, 12), (3, 11), (3, 13)])
def test_announced_counts_must_match(tmp_path, counts):
    assert run(tmp_path, states_document(), cases=counts[0], states=counts[1]) == 1


def test_an_empty_run_cannot_be_requested(tmp_path):
    document = states_document()
    document["cases"] = []
    with pytest.raises(SystemExit) as stop:
        run(tmp_path, document, cases=0, states=0)
    assert stop.value.code == 2


def test_truncated_or_malformed_files_fail(tmp_path, capsys):
    path = tmp_path / "export.json"
    arguments = [str(path), "--cases", "3", "--states", "12"]
    assert main(arguments) == 1  # no file
    payload = json.dumps(states_document())
    for text in ("", payload[:-1], payload[: len(payload) // 2], "[]", "{}", "null"):
        path.write_text(text, encoding="utf-8")
        assert main(arguments) == 1
    for field, value in (("schema_version", 2), ("kind", "other"), ("cases", None)):
        assert run(tmp_path, {**states_document(), field: value}) == 1
    invalid_gate = states_document()
    invalid_gate["cases"][0]["operations"][0] = ["CCX", 0, None, None]
    assert run(tmp_path, invalid_gate) == 1
    captured = capsys.readouterr()
    assert captured.err.count("FAILED: malformed export") == 11
    assert captured.out == ""


def test_missing_quantumvis_is_a_clear_error():
    # none in sys.modules makes the import fail even where the package is installed.
    code = (
        "import sys, runpy; sys.modules['quantumvis'] = None; "
        "runpy.run_module('scripts.check_browser_simulator', run_name='__main__')"
    )
    result = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True)
    assert result.returncode == 2
    assert "cannot import quantumvis" in result.stderr
    assert "QUANTUMVIS_PYTHON" in result.stderr
    assert result.stdout == ""


def test_page_values_pass_at_displayed_precision(tmp_path):
    report = check_document(page_document(), cases=1, states=4)
    assert report.problems == []
    # 8 rows of 3 numbers, 7 phases, 4 totals, and 4 spheres of 4 numbers.
    assert report.values == 8 * 3 + 7 + 4 + 4 * 4
    assert run(tmp_path, page_document(), cases=1, states=4) == 0


# (step, basis index, column, text); each is one wrong character or a wrong convention.
@pytest.mark.parametrize(
    ("step", "row", "column", "text"),
    [
        (1, 0, 1, "0.707106 + 0.000000i"),
        (1, 0, 1, "0.707108 + 0.000000i"),
        (2, 1, 1, "0.000000 − 0.707107i"),
        (1, 1, 1, "−0.707107 + 0.000000i"),
        (1, 0, 1, "0.7071 + 0.0000i"),
        (1, 0, 1, "NaN + NaNi"),
        (1, 0, 2, "0.500001"),
        (1, 0, 2, ""),
        (2, 1, 3, "−0.5000π"),
        (2, 1, 3, "0.5001π"),
        (2, 1, 3, "–undefined"),
        (0, 1, 3, "0.0000π"),
        (1, 1, 0, "|0⟩"),
    ],
)
def test_wrong_page_rows_fail(step, row, column, text):
    document = page_document()
    document["cases"][0]["states"][step]["rows"][row][column] = text
    assert len(page_problems(document)) == 1


@pytest.mark.parametrize(
    "label",
    [
        "Bloch sphere for q0: x 0.000, y −1.000, z 0.000, length 1.000",
        "Bloch sphere for q0: x 0.001, y 1.000, z 0.000, length 1.000",
        "Bloch sphere for q0: x 0.000, y 1.000, z 0.000, length 0.999",
        "Bloch sphere for q0: x 0.000, y 1.000, z 0.000, length 1.000, entangled",
        "Bloch sphere for q0: x 0.000, y 1.000, z 0.000, length >0.999",
        "Bloch sphere for q1: x 0.000, y 1.000, z 0.000, length 1.000",
        "Bloch sphere for q0: x NaN, y 1.000, z 0.000, length 1.000",
    ],
)
def test_wrong_bloch_values_fail(label):
    document = page_document()
    # s takes |+⟩ to the +y axis.
    document["cases"][0]["states"][2]["bloch"] = [label]
    assert len(page_problems(document)) == 1


@pytest.mark.parametrize(
    "change", [{"rows": []}, {"bloch": []}, {"total": ""}, {"total": "0.999999"}]
)
def test_missing_page_parts_fail(change):
    document = page_document()
    document["cases"][0]["states"][3].update(change)
    assert len(page_problems(document)) == 1


def test_entangled_page_values():
    label = "Bloch sphere for q{}: x 0.000, y 0.000, z 0.000, length 0.000, entangled"
    zero = ["0.000000 + 0.000000i", "0.000000", "–undefined"]
    half = ["0.707107 + 0.000000i", "0.500000", "0.0000π"]
    document = page_document()
    case = document["cases"][0]
    case.update(num_qubits=2, operations=BELL)
    sphere = "Bloch sphere for q{}: x {}.000, y 0.000, z {}.000, length 1.000"
    one = ["1.000000 + 0.000000i", "1.000000", "0.0000π"]
    shown = [
        ([one, zero, zero, zero], [sphere.format(0, 0, 1), sphere.format(1, 0, 1)]),
        ([half, half, zero, zero], [sphere.format(0, 1, 0), sphere.format(1, 0, 1)]),
        ([half, zero, zero, half], [label.format(0), label.format(1)]),
    ]
    case["states"] = [
        {
            "step": step,
            "rows": [[f"|{index:02b}⟩", *row] for index, row in enumerate(rows)],
            "total": "1.000000",
            "bloch": bloch,
        }
        for step, (rows, bloch) in enumerate(shown)
    ]
    assert problems(document, cases=1, states=3) == []
    case["states"][2]["bloch"][1] = label.format(1).removesuffix(", entangled")
    assert len(problems(document, cases=1, states=3)) == 1
    # big-endian labels put the q0 superposition on the wrong row.
    case["states"][2]["bloch"][1] = label.format(1)
    rows = case["states"][1]["rows"]
    rows[1][1:], rows[2][1:] = rows[2][1:], rows[1][1:]
    assert problems(document, cases=1, states=3)


def bloch_problems(circuit, ending):
    """check correct components followed by `ending`, the shown length and entangled label."""
    state = CPUSimulator().run(circuit).amplitudes
    labels = []
    for qubit in range(circuit.num_qubits):
        x, y, z = (f"{value:.3f}".replace("-", "−") for value in bloch_vector(state, qubit))
        labels.append(f"Bloch sphere for q{qubit}: x {x}, y {y}, z {z}, length {ending}")
    report = Report()
    check_bloch(report, "test", labels, state)
    return report.problems


# the length is 1 - angle**2 / 2, so these fall short of 1 by 8e-10 and 2e-12.
@pytest.mark.parametrize("angle", [4e-5, 2e-6])
def test_weak_entanglement_needs_the_entangled_label(angle):
    circuit = Circuit(2).add(Gate("RY", 0, angle=angle)).add(Gate("CX", 1, control=0))
    assert bloch_problems(circuit, ">0.999, entangled") == []
    assert len(bloch_problems(circuit, "1.000")) == 2


def test_product_states_reject_the_entangled_label():
    rng = np.random.default_rng(7)
    rotated = Circuit(3)
    for _ in range(128):
        name, target = str(rng.choice(["RX", "RY", "RZ"])), int(rng.integers(3))
        rotated.add(Gate(name, target, angle=float(rng.uniform(-12, 12))))
    for circuit in (Circuit(3), rotated):
        assert bloch_problems(circuit, "1.000") == []
        assert len(bloch_problems(circuit, "1.000, entangled")) == 3
        # the length and the label are both wrong here.
        assert len(bloch_problems(circuit, ">0.999, entangled")) == 6


def test_comparison_uses_the_cpu_backend(monkeypatch):
    calls = []
    original = CPUSimulator.run

    def spy(self, circuit, **kwargs):
        calls.append(circuit.operations)
        return original(self, circuit, **kwargs)

    monkeypatch.setattr(CPUSimulator, "run", spy)
    assert problems(states_document()) == []
    assert [len(operations) for operations in calls] == [*range(3), *range(8), 0]
    assert calls[2] == Circuit(2).add(Gate("H", 0)).add(Gate("CX", 1, control=0)).operations
