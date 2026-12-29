"""export cpu states that the browser simulator must reproduce."""

from __future__ import annotations

import argparse
import hashlib
import importlib
import json
import math
import platform
import random
from pathlib import Path

import numpy as np

from quantumvis import Circuit, CPUSimulator
from quantumvis.gates import Gate
from quantumvis.state import StateVector

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "web/tests/fixtures/cpu-reference.json"
SEED = 20261229
CPU_MODULES = (
    "quantumvis",
    "quantumvis._validation",
    "quantumvis.circuit",
    "quantumvis.gates",
    "quantumvis.measurement",
    "quantumvis.state",
    "quantumvis.cpu",
    "quantumvis.cpu.simulator",
)
FIXED_GATES = ("X", "Y", "Z", "H", "S", "T")
ROTATIONS = ("RX", "RY", "RZ")
CONTROLLED = ("CX", "CZ")
GATE_CASE_QUBITS = range(1, 5)
ANGLES = (
    0.0,
    math.pi / 2,
    math.pi,
    -math.pi,
    2 * math.pi,
    4 * math.pi,
    -0.7,
    1e-9,
    1e6,
    -987654321.125,
)
RANDOM_QUBITS = range(1, 7)
# short circuits store every prefix; long ones store only the final state.
SHORT_CIRCUITS, SHORT_OPERATIONS = 2, 16
LONG_CIRCUITS, LONG_OPERATIONS = 4, 128


def source_hashes() -> dict[str, str]:
    """verify the imported cpu source matches the checkout before exporting."""
    hashes = {}
    for name in CPU_MODULES:
        module = importlib.import_module(name)
        loaded = Path(module.__file__).read_bytes()
        relative = "src/" + name.replace(".", "/")
        relative += "/__init__.py" if hasattr(module, "__path__") else ".py"
        if loaded != (ROOT / relative).read_bytes():
            raise RuntimeError(
                "imported source differs from checkout; install with pip install -e ."
            )
        hashes[relative] = hashlib.sha256(loaded).hexdigest()
    script = Path(__file__).resolve()
    hashes[script.relative_to(ROOT).as_posix()] = hashlib.sha256(script.read_bytes()).hexdigest()
    return hashes


def generator(*key: object) -> random.Random:
    # only random() is used: python guarantees its sequence for a given seed.
    return random.Random("/".join(map(str, (SEED, *key))))


def initial_state(num_qubits: int) -> np.ndarray:
    """return a seeded normalized state with every amplitude nonzero."""
    rng = generator("initial", num_qubits)
    parts = [rng.random() - 0.5 for _ in range(2 << num_qubits)]
    norm = math.sqrt(math.fsum(part * part for part in parts))
    values = np.array(parts) / norm
    return values[::2] + 1j * values[1::2]


def random_gate(rng: random.Random, num_qubits: int) -> Gate:
    names = FIXED_GATES + ROTATIONS + (CONTROLLED if num_qubits > 1 else ())
    name = names[int(rng.random() * len(names))]
    target = int(rng.random() * num_qubits)
    if name in CONTROLLED:
        offset = 1 + int(rng.random() * (num_qubits - 1))
        return Gate(name, target, control=(target + offset) % num_qubits)
    if name in ROTATIONS:
        return Gate(name, target, angle=(rng.random() - 0.5) * 8 * math.pi)
    return Gate(name, target)


def random_circuit(num_qubits: int, length: int, index: int) -> Circuit:
    rng = generator("circuit", num_qubits, length, index)
    circuit = Circuit(num_qubits)
    for _ in range(length):
        circuit.add(random_gate(rng, num_qubits))
    return circuit


def operation(gate: Gate) -> list:
    return [gate.name, gate.target, gate.control, gate.angle]


def state_record(state: StateVector) -> dict:
    return {
        "real": state.amplitudes.real.tolist(),
        "imag": state.amplitudes.imag.tolist(),
        "probabilities": state.probabilities().tolist(),
    }


def gates_for(num_qubits: int) -> list[Gate]:
    """list every gate at every target or ordered control-target pair."""
    gates = []
    for target in range(num_qubits):
        gates += [Gate(name, target) for name in FIXED_GATES]
        gates += [Gate(name, target, angle=angle) for name in ROTATIONS for angle in ANGLES]
        gates += [
            Gate(name, target, control=control)
            for name in CONTROLLED
            for control in range(num_qubits)
            if control != target
        ]
    return gates


def gate_cases() -> list[dict]:
    simulator = CPUSimulator()
    return [
        {
            "num_qubits": num_qubits,
            "operation": operation(gate),
            "state": state_record(
                simulator.run(
                    Circuit(num_qubits).add(gate), initial_state=initial_state(num_qubits)
                )
            ),
        }
        for num_qubits in GATE_CASE_QUBITS
        for gate in gates_for(num_qubits)
    ]


def circuit_case(name: str, circuit: Circuit, *, every_prefix: bool) -> dict:
    """run from zero, recording states after the listed operation counts."""
    simulator = CPUSimulator()
    last = len(circuit.operations)
    steps = list(range(last + 1)) if every_prefix else [last]
    states = []
    for step in steps:
        prefix = Circuit(circuit.num_qubits)
        for gate in circuit.operations[:step]:
            prefix.add(gate)
        states.append(state_record(simulator.run(prefix)))
    return {
        "id": name,
        "num_qubits": circuit.num_qubits,
        "operations": [operation(gate) for gate in circuit.operations],
        "steps": steps,
        "states": states,
    }


def circuit_cases() -> list[dict]:
    cases = [circuit_case("bell", Circuit(2).h(0).cx(0, 1), every_prefix=True)]
    for num_qubits in range(3, 7):
        ghz = Circuit(num_qubits).h(0)
        for target in range(1, num_qubits):
            ghz.cx(target - 1, target)
        cases.append(circuit_case(f"ghz-{num_qubits}", ghz, every_prefix=True))
    for kind, count, length in (
        ("short", SHORT_CIRCUITS, SHORT_OPERATIONS),
        ("long", LONG_CIRCUITS, LONG_OPERATIONS),
    ):
        cases += [
            circuit_case(
                f"{kind}-{num_qubits}-{index}",
                random_circuit(num_qubits, length, index),
                every_prefix=kind == "short",
            )
            for num_qubits in RANDOM_QUBITS
            for index in range(count)
        ]
    return cases


def build_reference() -> dict:
    hashes = source_hashes()
    gates, circuits = gate_cases(), circuit_cases()
    return {
        "schema_version": 1,
        "metadata": {
            "backend": "numpy_cpu",
            "precision": "complex128",
            "bit_order": "little-endian; q0 is least significant; labels read q[n-1]…q0",
            "operation_fields": ["name", "target", "control", "angle"],
            "python_version": platform.python_version(),
            "numpy_version": np.__version__,
            "seed": SEED,
            "counts": {
                "gate_cases": len(gates),
                "circuit_cases": len(circuits),
                "circuit_states": sum(len(case["states"]) for case in circuits),
            },
            "source_sha256": hashes,
        },
        "initial_states": [
            {
                "num_qubits": num_qubits,
                "real": initial_state(num_qubits).real.tolist(),
                "imag": initial_state(num_qubits).imag.tolist(),
            }
            for num_qubits in GATE_CASE_QUBITS
        ],
        "gate_cases": gates,
        "circuit_cases": circuits,
    }


def dump(reference: dict) -> str:
    """write one case per line, so the file stays small and diffs stay readable."""

    def compact(value: object) -> str:
        return json.dumps(value, separators=(",", ":"), ensure_ascii=False, allow_nan=False)

    sections = []
    for key, value in reference.items():
        body = "[\n" + ",\n".join(map(compact, value)) + "\n]" if isinstance(value, list) else None
        sections.append(f"{compact(key)}:{body or compact(value)}")
    return "{\n" + ",\n".join(sections) + "\n}\n"


def export(output: Path = DEFAULT_OUTPUT) -> None:
    payload = dump(build_reference())
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(payload, encoding="utf-8", newline="\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    export(args.output)
    print(f"exported cpu reference states to {args.output}")


if __name__ == "__main__":
    main()
