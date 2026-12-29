import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  applyGate, applyMatrix, probabilities, runCircuit, runPrefixes, zeroState,
} from '../../src/playground/sim/simulator';
import { CONTROLLED_GATES, ROTATION_GATES, SINGLE_GATES } from '../../src/playground/types';
import type { Circuit, GateName, GateOp, QuantumState } from '../../src/playground/types';

// absolute, with no relative tolerance and no global-phase alignment.
const TOLERANCE = 1e-12;

type Operation = readonly [GateName, number, number | null, number | null];
interface StateRecord {
  readonly real: readonly number[];
  readonly imag: readonly number[];
  readonly probabilities: readonly number[];
}
interface GateCase {
  readonly num_qubits: number;
  readonly operation: Operation;
  readonly state: StateRecord;
}
interface CircuitCase {
  readonly id: string;
  readonly num_qubits: number;
  readonly operations: readonly Operation[];
  readonly steps: readonly number[];
  readonly states: readonly StateRecord[];
}
interface Reference {
  readonly schema_version: number;
  readonly metadata: {
    readonly backend: string;
    readonly precision: string;
    readonly counts: Readonly<Record<string, number>>;
  };
  readonly initial_states: readonly {
    readonly num_qubits: number;
    readonly real: readonly number[];
    readonly imag: readonly number[];
  }[];
  readonly gate_cases: readonly GateCase[];
  readonly circuit_cases: readonly CircuitCase[];
}
type Apply = (state: QuantumState, op: GateOp) => QuantumState;

const reference = JSON.parse(readFileSync('tests/fixtures/cpu-reference.json', 'utf8')) as Reference;

const toGate = ([name, target, control, angle]: Operation): GateOp => ({ name, target, control, angle });

const toCircuit = (item: CircuitCase): Circuit => ({
  numQubits: item.num_qubits,
  operations: item.operations.map(toGate),
});

const initialStates = new Map(reference.initial_states.map(item => [item.num_qubits, {
  numQubits: item.num_qubits,
  real: Float64Array.from(item.real),
  imag: Float64Array.from(item.imag),
} satisfies QuantumState]));

function initialState(numQubits: number): QuantumState {
  const state = initialStates.get(numQubits);
  if (!state) throw new Error(`no initial state for ${numQubits} qubits`);
  return { numQubits, real: state.real.slice(), imag: state.imag.slice() };
}

// a missing, extra, or non-finite value counts as an infinite deviation.
function maxDifference(actual: ArrayLike<number>, expected: readonly number[], size: number): number {
  if (actual.length !== size || expected.length !== size) return Infinity;
  let max = 0;
  for (let index = 0; index < size; index++) {
    const difference = Math.abs(actual[index] - expected[index]);
    if (!Number.isFinite(difference)) return Infinity;
    max = Math.max(max, difference);
  }
  return max;
}

function deviation(state: QuantumState, expected: StateRecord, numQubits: number) {
  const size = 2 ** numQubits;
  return {
    amplitude: Math.max(
      maxDifference(state.real, expected.real, size),
      maxDifference(state.imag, expected.imag, size),
    ),
    probability: maxDifference(probabilities(state), expected.probabilities, size),
  };
}

const matches = (state: QuantumState, expected: StateRecord, numQubits: number) => {
  const result = deviation(state, expected, numQubits);
  return result.amplitude <= TOLERANCE && result.probability <= TOLERANCE;
};

function report(label: string, results: readonly ReturnType<typeof deviation>[]) {
  const amplitude = Math.max(...results.map(result => result.amplitude));
  const probability = Math.max(...results.map(result => result.probability));
  const description = `${results.length} states, max deviation: amplitude ${amplitude.toExponential(2)}, `
    + `probability ${probability.toExponential(2)}`;
  test.info().annotations.push({ type: label, description });
  console.log(`${label}: ${description}`);
  expect(amplitude).toBeLessThanOrEqual(TOLERANCE);
  expect(probability).toBeLessThanOrEqual(TOLERANCE);
}

test('fixture holds every expected gate case and circuit', () => {
  expect(reference.schema_version).toBe(1);
  expect(reference.metadata).toMatchObject({
    backend: 'numpy_cpu',
    precision: 'complex128',
    counts: { gate_cases: 400, circuit_cases: 41, circuit_states: 253 },
  });
  expect(reference.initial_states.map(item => item.num_qubits)).toEqual([1, 2, 3, 4]);
  // built here from the browser gate list, not from counts stored in the file.
  const angles = [
    0, Math.PI / 2, Math.PI, -Math.PI, 2 * Math.PI, 4 * Math.PI, -0.7, 1e-9, 1e6, -987654321.125,
  ];
  const rotations: readonly string[] = ROTATION_GATES;
  const expected: string[] = [];
  for (const n of [1, 2, 3, 4]) {
    for (let target = 0; target < n; target++) {
      for (const name of SINGLE_GATES) {
        for (const angle of rotations.includes(name) ? angles : [null]) {
          expected.push(JSON.stringify([n, name, target, null, angle]));
        }
      }
      for (const name of CONTROLLED_GATES) {
        for (let control = 0; control < n; control++) {
          if (control !== target) expected.push(JSON.stringify([n, name, target, control, null]));
        }
      }
    }
  }
  const actual = reference.gate_cases.map(item => JSON.stringify([item.num_qubits, ...item.operation]));
  expect(actual).toHaveLength(400);
  expect(actual.sort()).toEqual(expected.sort());

  const ids = ['bell', 'ghz-3', 'ghz-4', 'ghz-5', 'ghz-6'];
  for (let n = 1; n <= 6; n++) for (const index of [0, 1]) ids.push(`short-${n}-${index}`);
  for (let n = 1; n <= 6; n++) for (const index of [0, 1, 2, 3]) ids.push(`long-${n}-${index}`);
  expect(reference.circuit_cases.map(item => item.id)).toEqual(ids);
  for (const item of reference.circuit_cases) {
    const [kind, size] = item.id.split('-');
    expect(item.num_qubits).toBe(kind === 'bell' ? 2 : Number(size));
    const length = kind === 'long' ? 128 : kind === 'short' ? 16 : item.num_qubits;
    expect(item.operations).toHaveLength(length);
    expect(item.steps).toEqual(kind === 'long' ? [128] : Array.from({ length: length + 1 }, (_, step) => step));
    expect(item.states).toHaveLength(item.steps.length);
  }
  expect(reference.circuit_cases.flatMap(item => item.states)).toHaveLength(253);
});

test('every gate matches the cpu backend from a random state', () => {
  const single: ReturnType<typeof deviation>[] = [];
  const circuit: ReturnType<typeof deviation>[] = [];
  for (const item of reference.gate_cases) {
    const op = toGate(item.operation);
    const initial = initialState(item.num_qubits);
    single.push(deviation(applyGate(initial, op), item.state, item.num_qubits));
    circuit.push(deviation(
      runCircuit({ numQubits: item.num_qubits, operations: [op] }, initial), item.state, item.num_qubits,
    ));
    expect(initial).toEqual(initialState(item.num_qubits));
  }
  expect(single).toHaveLength(400);
  report('applyGate', single);
  report('runCircuit from a random state', circuit);
});

test('circuits match the cpu backend at every recorded step', () => {
  const prefixes: ReturnType<typeof deviation>[] = [];
  const finals: ReturnType<typeof deviation>[] = [];
  for (const item of reference.circuit_cases) {
    const circuit = toCircuit(item);
    const states = runPrefixes(circuit);
    expect(states).toHaveLength(circuit.operations.length + 1);
    item.steps.forEach((step, index) => {
      prefixes.push(deviation(states[step], item.states[index], item.num_qubits));
    });
    finals.push(deviation(runCircuit(circuit), item.states[item.states.length - 1], item.num_qubits));
  }
  expect(prefixes).toHaveLength(253);
  expect(finals).toHaveLength(41);
  report('runPrefixes', prefixes);
  report('runCircuit', finals);
});

test.describe('the same comparison rejects wrong semantics', () => {
  // returns the gate cases that a changed simulator fails.
  const rejected = (apply: Apply, cases = reference.gate_cases) => cases.filter(item => (
    !matches(apply(initialState(item.num_qubits), toGate(item.operation)), item.state, item.num_qubits)
  ));
  const named = (name: GateName) => reference.gate_cases.filter(item => item.operation[0] === name);
  const rejectedCircuits = (apply: Apply) => reference.circuit_cases.filter(item => {
    const final = item.operations.map(toGate).reduce(apply, zeroState(item.num_qubits));
    return !matches(final, item.states[item.states.length - 1], item.num_qubits);
  }).map(item => item.id);

  test('unchanged semantics pass, so rejections come from the mutation', () => {
    expect(rejected(applyGate)).toEqual([]);
    expect(rejectedCircuits(applyGate)).toEqual([]);
  });

  test('swapped cx control and target', () => {
    const swapped: Apply = (state, op) => applyGate(
      state, op.name === 'CX' && op.control !== null ? { ...op, target: op.control, control: op.target } : op,
    );
    expect(named('CX')).toHaveLength(20);
    expect(rejected(swapped)).toEqual(named('CX'));
    expect(rejectedCircuits(swapped)).toEqual(expect.arrayContaining(['bell', 'ghz-3', 'ghz-6']));
  });

  test('conjugated s', () => {
    const conjugated: Apply = (state, op) => (
      op.name === 'S' ? applyMatrix(state, [1, 0, 0, 0, 0, 0, 0, -1], op.target, null) : applyGate(state, op)
    );
    expect(named('S')).toHaveLength(10);
    expect(rejected(conjugated)).toEqual(named('S'));
  });

  test('rz replaced by a phase gate that differs only by a global phase', () => {
    const phaseGate: Apply = (state, op) => (
      op.name === 'RZ' && op.angle !== null
        ? applyMatrix(state, [1, 0, 0, 0, 0, 0, Math.cos(op.angle), Math.sin(op.angle)], op.target, null)
        : applyGate(state, op)
    );
    // at 0 and 4π both gates are the identity, so there is nothing to detect.
    const distinct = named('RZ').filter(item => item.operation[3] !== 0 && item.operation[3] !== 4 * Math.PI);
    expect(distinct).toHaveLength(80);
    expect(rejected(phaseGate)).toEqual(distinct);
  });

  test('reversed qubit order', () => {
    const reversed: Apply = (state, op) => {
      const flip = (qubit: number) => state.numQubits - 1 - qubit;
      return applyGate(state, {
        ...op, target: flip(op.target), control: op.control === null ? null : flip(op.control),
      });
    };
    // rotations by 0, 2π, and 4π are ±identity on any qubit, so moving them changes nothing.
    const identity = ({ operation: [, , , angle] }: GateCase) => (
      angle !== null && [0, 2 * Math.PI, 4 * Math.PI].includes(angle)
    );
    const moved = (item: GateCase) => {
      const [name, target, control] = item.operation;
      const last = item.num_qubits - 1;
      if (control === null) return last - target !== target;
      // cz is symmetric, so reversing a mirrored pair leaves it unchanged.
      return !(name === 'CZ' && control + target === last);
    };
    const label = (item: GateCase) => `${item.num_qubits} qubits: ${item.operation.join(' ')}`;
    expect(rejected(reversed).length).toBeGreaterThan(200);
    expect(rejected(reversed).map(label)).toEqual(
      reference.gate_cases.filter(item => moved(item) && !identity(item)).map(label),
    );
  });

  test('missing, short, or non-finite values', () => {
    const { state, num_qubits: n } = reference.gate_cases[0];
    const actual: QuantumState = {
      numQubits: n, real: Float64Array.from(state.real), imag: Float64Array.from(state.imag),
    };
    expect(matches(actual, state, n)).toBe(true);
    expect(matches(actual, { ...state, imag: [] }, n)).toBe(false);
    expect(matches(actual, { ...state, probabilities: state.probabilities.slice(1) }, n)).toBe(false);
    expect(matches({ ...actual, real: actual.real.map(() => NaN) }, state, n)).toBe(false);
    expect(matches({ ...actual, real: actual.real.map(value => value + 2e-12) }, state, n)).toBe(false);
  });
});
