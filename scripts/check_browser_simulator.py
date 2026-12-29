"""compare states exported by the browser simulator with the cpu backend."""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from collections.abc import Iterator
from pathlib import Path

try:
    import numpy as np

    from quantumvis import Circuit, CPUSimulator, Gate
except ImportError as error:
    print(
        f"cannot import quantumvis with {sys.executable}: {error}\n"
        "run `python -m pip install -e .` from the repository root, or point "
        "QUANTUMVIS_PYTHON at an interpreter that has it.",
        file=sys.stderr,
    )
    raise SystemExit(2) from None

SCHEMA_VERSION = 1
# absolute, with no relative tolerance and no global-phase alignment.
ATOL = 1e-12
# the page shows no phase below this magnitude, and calls a qubit entangled below this length.
ZERO_MAGNITUDE = 1e-12
ENTANGLED_BELOW = 1 - 1e-12
# either label is right this close to the margin. rounding moves a length by about 1e-14, and
# length 1 itself must stay outside, so that product states are checked.
LENGTH_ROUNDING = 1e-13
SHOWN_PROBLEMS = 20

UNSIGNED = r"\d+\.\d{6}"
AMPLITUDE = re.compile(rf"(−?{UNSIGNED}) ([+−]) ({UNSIGNED})i")
PROBABILITY = re.compile(UNSIGNED)
PHASE = re.compile(r"(−?[01]\.\d{4})π")
COMPONENT = r"−?\d\.\d{3}"
BLOCH = re.compile(
    rf"Bloch sphere for q(\d+): x ({COMPONENT}), y ({COMPONENT}), z ({COMPONENT}), "
    r"length (>0\.999|\d\.\d{3})(, entangled)?"
)


class Report:
    """counts and problems from one export."""

    def __init__(self) -> None:
        self.cases = 0
        self.states = 0
        self.values = 0
        self.max_deviation = 0.0
        self.problems: list[str] = []

    def fail(self, where: str, message: str) -> None:
        self.problems.append(f"{where}: {message}")

    def compare(self, where: str, difference: float, limit: float, detail: str) -> None:
        self.values += 1
        self.max_deviation = max(self.max_deviation, difference)
        # written so that nan fails.
        if not difference <= limit:
            self.fail(where, f"{detail}, difference {difference:.3e} exceeds {limit:.3e}")


def prefix_states(num_qubits: int, operations: list) -> Iterator[np.ndarray]:
    """run every prefix from zero through the public circuit api."""
    gates = [
        Gate(name, target, control=control, angle=angle)
        for name, target, control, angle in operations
    ]
    simulator = CPUSimulator()
    for length in range(len(gates) + 1):
        circuit = Circuit(num_qubits)
        for gate in gates[:length]:
            circuit.add(gate)
        yield simulator.run(circuit).amplitudes


def basis_label(index: int, num_qubits: int) -> str:
    return f"|{index:0{num_qubits}b}⟩"


def is_finite_list(values: object, size: int) -> bool:
    # json writes nan and infinity from javascript as null.
    return (
        isinstance(values, list)
        and len(values) == size
        and all(type(value) in (int, float) and math.isfinite(value) for value in values)
    )


def check_amplitudes(report: Report, where: str, state: dict, expected: np.ndarray) -> None:
    for part in ("real", "imag"):
        if not is_finite_list(state[part], expected.size):
            report.fail(where, f"{part} must hold {expected.size} finite numbers")
            return
    actual = np.array(state["real"]) + 1j * np.array(state["imag"])
    num_qubits = expected.size.bit_length() - 1
    for index, (browser, cpu) in enumerate(zip(actual, expected, strict=True)):
        report.compare(
            f"{where} {basis_label(index, num_qubits)}",
            float(abs(browser - cpu)),
            ATOL,
            f"browser {browser:.17g}, cpu {cpu:.17g}",
        )


def number(text: str) -> float:
    return float(text.replace("−", "-"))


def check_shown(
    report: Report, where: str, name: str, text: str, expected: float, digits: int
) -> None:
    """a correctly rounded value is at most half a unit in the last shown digit away."""
    report.compare(
        where,
        abs(number(text) - expected),
        0.5 * 10**-digits + ATOL,
        f"page shows {name} {text}, cpu {expected:.12g}",
    )


def check_phase(report: Report, where: str, text: str, expected: complex) -> None:
    magnitude = abs(expected)
    if text == "–undefined":
        if magnitude > ZERO_MAGNITUDE + ATOL:
            report.fail(where, f"page shows no phase for magnitude {magnitude:.3e}")
        return
    match = PHASE.fullmatch(text)
    if match is None:
        report.fail(where, f"unreadable phase {text!r}")
    elif magnitude < ZERO_MAGNITUDE - ATOL / 2:
        report.fail(where, f"page shows phase {text} for magnitude {magnitude:.3e}")
    else:
        # in units of π; -1 and 1 are the same phase.
        turns = float(np.angle(expected)) / math.pi
        difference = abs(math.remainder(number(match[1]) - turns, 2))
        # an amplitude error of ATOL turns a small amplitude by a larger angle.
        limit = 0.5e-4 + ATOL / magnitude if magnitude else 1.0
        report.compare(where, difference, limit, f"page shows phase {text}, cpu {turns:.12g}π")


def check_rows(report: Report, where: str, rows: list, expected: np.ndarray) -> None:
    num_qubits = expected.size.bit_length() - 1
    labels = [basis_label(index, num_qubits) for index in range(expected.size)]
    if [row[0] for row in rows] != labels:
        report.fail(where, f"expected {expected.size} basis rows in order")
        return
    for (label, amplitude, probability, phase), value in zip(rows, expected, strict=True):
        place = f"{where} {label}"
        match = AMPLITUDE.fullmatch(amplitude)
        if match is None or PROBABILITY.fullmatch(probability) is None:
            report.fail(place, f"unreadable values {amplitude!r}, {probability!r}")
            continue
        real, sign, imag = match.groups()
        check_shown(report, place, "real part", real, value.real, 6)
        check_shown(report, place, "imaginary part", sign.strip("+") + imag, value.imag, 6)
        check_shown(report, place, "probability", probability, abs(value) ** 2, 6)
        check_phase(report, place, phase, complex(value))


def bloch_vector(state: np.ndarray, qubit: int) -> tuple[float, float, float]:
    pairs = state.reshape(-1, 2, 1 << qubit)
    low, high = pairs[:, 0, :].ravel(), pairs[:, 1, :].ravel()
    coherence = np.vdot(low, high)
    return (
        float(2 * coherence.real),
        float(2 * coherence.imag),
        float(np.vdot(low, low).real - np.vdot(high, high).real),
    )


def check_bloch(report: Report, where: str, labels: list, expected: np.ndarray) -> None:
    num_qubits = expected.size.bit_length() - 1
    matches = [BLOCH.fullmatch(label) for label in labels]
    if [match and int(match[1]) for match in matches] != list(range(num_qubits)):
        report.fail(where, f"expected {num_qubits} readable bloch spheres in order, got {labels}")
        return
    for qubit, match in enumerate(matches):
        place = f"{where} q{qubit}"
        vector = bloch_vector(expected, qubit)
        length = math.hypot(*vector)
        for axis, text, value in zip("xyz", match.groups()[1:4], vector, strict=True):
            check_shown(report, place, f"bloch {axis}", text, value, 3)
        if match[5] == ">0.999":
            if not 0.9995 - ATOL <= length <= ENTANGLED_BELOW + LENGTH_ROUNDING:
                report.fail(place, f"page shows length >0.999, cpu {length:.12g}")
        else:
            check_shown(report, place, "bloch length", match[5], length, 3)
        if abs(length - ENTANGLED_BELOW) > LENGTH_ROUNDING:
            if (match[6] is not None) != (length < ENTANGLED_BELOW):
                report.fail(place, f"wrong entangled label for length {length:.12g}")


def check_page(report: Report, where: str, state: dict, expected: np.ndarray) -> None:
    check_rows(report, where, state["rows"], expected)
    if PROBABILITY.fullmatch(state["total"]) is None:
        report.fail(where, f"unreadable total {state['total']!r}")
    else:
        norm = float(np.vdot(expected, expected).real)
        check_shown(report, where, "total probability", state["total"], norm, 6)
    check_bloch(report, where, state["bloch"], expected)


CHECKS = {"states": check_amplitudes, "page": check_page}


def check_case(report: Report, case: dict, check) -> None:
    where = f"{case['id']} ({case['num_qubits']} qubits)"
    operations, states = case["operations"], case["states"]
    steps = [state["step"] for state in states]
    if steps != list(range(len(operations) + 1)):
        report.fail(where, f"expected every step from 0 to {len(operations)}, got {steps}")
        return
    before = len(report.problems)
    for state, expected in zip(states, prefix_states(case["num_qubits"], operations), strict=True):
        check(report, f"{where} step {state['step']}", state, expected)
        report.states += 1
    report.cases += 1
    if len(report.problems) > before:
        report.problems[before] += f"\n  operations: {json.dumps(operations)}"


def check_document(document: dict, *, cases: int, states: int) -> Report:
    """compare every state and require exactly the announced number of cases and states."""
    if document["schema_version"] != SCHEMA_VERSION:
        raise ValueError(f"unsupported schema_version {document['schema_version']!r}")
    check = CHECKS[document["kind"]]
    report = Report()
    ids = [case["id"] for case in document["cases"]]
    if len(set(ids)) != len(ids):
        report.fail("export", "duplicate case ids")
    for case in document["cases"]:
        check_case(report, case, check)
    for name, actual, wanted in (("cases", report.cases, cases), ("states", report.states, states)):
        if actual != wanted:
            report.fail("export", f"compared {actual} {name}, expected {wanted}")
    return report


def positive(text: str) -> int:
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError("must be at least 1")
    return value


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path)
    # counted by the caller from its circuit list, so a short export cannot pass.
    parser.add_argument("--cases", type=positive, required=True)
    parser.add_argument("--states", type=positive, required=True)
    args = parser.parse_args(argv)
    try:
        document = json.loads(args.export.read_text(encoding="utf-8"))
        report = check_document(document, cases=args.cases, states=args.states)
        name = f"{document['source']} (seed {document['seed']})"
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        print(f"FAILED: malformed export: {type(error).__name__}: {error}", file=sys.stderr)
        return 1
    limit = f"atol {ATOL:g}" if document["kind"] == "states" else "displayed precision"
    print(
        f"{name}: {report.cases} cases, {report.states} states, {report.values} values, "
        f"max deviation {report.max_deviation:.3e}, {limit}"
    )
    if report.problems:
        shown = report.problems[:SHOWN_PROBLEMS]
        hidden = len(report.problems) - len(shown)
        more = [f"and {hidden} more"] if hidden else []
        print("\n".join([f"FAILED: {len(report.problems)} problems", *shown, *more]))
        return 1
    print("OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
