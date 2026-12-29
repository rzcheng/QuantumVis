import { expect, test } from '@playwright/test';
import lesson from '../../src/playground/lessons/deutschJozsa';
import { validateCircuit } from '../../src/playground/model/circuit';
import { blochVector } from '../../src/playground/sim/bloch';
import { probabilities, runCircuit } from '../../src/playground/sim/simulator';
import type { Circuit, GateOp, QuantumState } from '../../src/playground/types';

const TOLERANCE = 1e-12;
const one = (name: 'X' | 'Z' | 'H' | 'S', target: number): GateOp => ({ name, target, control: null, angle: null });
const two = (name: 'CX' | 'CZ', control: number, target: number): GateOp => ({ name, target, control, angle: null });
const circuit = (...operations: GateOp[]): Circuit => ({ numQubits: 3, operations });
const prepare = [one('X', 2), one('H', 2), one('H', 0), one('H', 1)];
const recombine = [one('H', 0), one('H', 1)];
const full = (...oracle: GateOp[]) => circuit(...prepare, ...oracle, ...recombine);

const x0 = two('CX', 0, 2);
const x1 = two('CX', 1, 2);
const not = one('X', 2);
// table is f(00), f(01), f(10), f(11) with x = q1q0; reads is the certain input outcome.
const oracles = [
  { name: '0', table: [0, 0, 0, 0], gates: [], reads: 0 },
  { name: '1', table: [1, 1, 1, 1], gates: [not], reads: 0 },
  { name: 'x0', table: [0, 1, 0, 1], gates: [x0], reads: 1 },
  { name: 'not x0', table: [1, 0, 1, 0], gates: [x0, not], reads: 1 },
  { name: 'x1', table: [0, 0, 1, 1], gates: [x1], reads: 2 },
  { name: 'not x1', table: [1, 1, 0, 0], gates: [x1, not], reads: 2 },
  { name: 'x0 xor x1', table: [0, 1, 1, 0], gates: [x0, x1], reads: 3 },
  { name: 'not (x0 xor x1)', table: [1, 0, 0, 1], gates: [x0, x1, not], reads: 3 },
];

function stateAtCursor(id: string): QuantumState {
  const step = lesson.steps.find((item) => item.id === id);
  if (!step) throw new Error(`missing step ${id}`);
  return runCircuit({ ...step.circuit, operations: step.circuit.operations.slice(0, step.cursor) });
}

// probability of each q1q0 value, summed over the ancilla.
function inputs(state: QuantumState): number[] {
  const p = probabilities(state);
  return [0, 1, 2, 3].map((x) => p[x] + p[x + 4]);
}

function expectValues(actual: ArrayLike<number>, expected: readonly number[]) {
  expect(actual.length).toBe(expected.length);
  expected.forEach((value, i) => expect(Math.abs(actual[i] - value), `index ${i}`).toBeLessThanOrEqual(TOLERANCE));
}

const certain = (x: number) => [0, 1, 2, 3].map((i) => Number(i === x));

test('structure is valid', () => {
  expect(lesson.id).toBe('deutsch-jozsa');
  expect(lesson.steps.length).toBeGreaterThanOrEqual(7);
  expect(lesson.steps.length).toBeLessThanOrEqual(9);
  expect(new Set(lesson.steps.map((step) => step.id)).size).toBe(lesson.steps.length);
  for (const step of lesson.steps) {
    expect(validateCircuit(step.circuit)).toEqual(step.circuit);
    expect(step.circuit.numQubits).toBe(3);
    expect(Number.isInteger(step.cursor)).toBe(true);
    expect(step.cursor).toBeGreaterThanOrEqual(0);
    expect(step.cursor).toBeLessThanOrEqual(step.circuit.operations.length);
    if (step.task) expect(validateCircuit(step.task.solution)).toEqual(step.task.solution);
  }
  expect(JSON.stringify(lesson)).not.toContain('\u2014');
});

test('the oracle list is every constant or balanced function of two bits', () => {
  const promised = Array.from({ length: 16 }, (_, bits) => [0, 1, 2, 3].map((x) => (bits >> x) & 1))
    .filter((table) => [0, 2, 4].includes(table.reduce((sum, bit) => sum + bit, 0)));
  expect(promised).toHaveLength(8);
  expect(oracles.map(({ table }) => table.join('')).sort()).toEqual(promised.map((table) => table.join('')).sort());
});

for (const { name, table, gates, reads } of oracles) {
  test(`f = ${name}: bit oracle, phase oracle and readout`, () => {
    for (let index = 0; index < 8; index += 1) {
      const setup = [0, 1, 2].filter((q) => (index >> q) & 1).map((q) => one('X', q));
      const state = runCircuit(circuit(...setup, ...gates));
      const output = index ^ (table[index & 3] << 2);
      expectValues(state.real, Array.from({ length: 8 }, (_, i) => Number(i === output)));
      expectValues(state.imag, Array(8).fill(0));
    }

    const signed = runCircuit(circuit(...prepare, ...gates));
    expectValues(signed.real, Array.from({ length: 8 }, (_, i) =>
      (-1) ** (table[i & 3] + (i >> 2)) / Math.sqrt(8)));
    expectValues(signed.imag, Array(8).fill(0));

    const final = runCircuit(full(...gates));
    const mean = table.reduce((sum, bit) => sum + (-1) ** bit, 0) / 4;
    const constant = new Set(table).size === 1;
    expect(mean ** 2).toBe(constant ? 1 : 0);
    expectValues([final.real[0], final.real[4]], [mean / Math.SQRT2, -mean / Math.SQRT2]);
    expectValues(inputs(final), certain(reads));
  });
}

test('single classical queries give the stated outputs', () => {
  expectValues(probabilities(stateAtCursor('dj-promise')), [0, 0, 0, 0, 0, 1, 0, 0]);
  expectValues(probabilities(stateAtCursor('dj-classical')), [0, 0, 1, 0, 0, 0, 0, 0]);
});

test('classical query counts are right', () => {
  const tables = oracles.map(({ table }) => table);
  const kind = (table: number[]) => new Set(table).size === 1;
  // a set of queries is decisive for f if every promised function agreeing on it has the same kind.
  const decisive = (table: number[], asked: number[]) => tables
    .filter((other) => asked.every((x) => other[x] === table[x]))
    .every((other) => kind(other) === kind(table));
  const sets = Array.from({ length: 16 }, (_, bits) => [0, 1, 2, 3].filter((x) => (bits >> x) & 1));
  // two queries can always be answered with equal values, so no strategy is safe with 2; any 3 are enough.
  for (const asked of sets.filter((set) => set.length === 2)) expect(decisive([0, 0, 0, 0], asked)).toBe(false);
  for (const asked of sets.filter((set) => set.length === 3)) {
    for (const table of tables) expect(decisive(table, asked)).toBe(true);
  }
  expect(2 ** (2 - 1) + 1).toBe(3);
  expect(decisive([0, 1, 0, 1], [1, 2])).toBe(true);
  expect(decisive([0, 1, 0, 1], [0, 2])).toBe(false);

  // enumerate all sequences of k independent queries: a balanced f looks constant with probability 2^(1-k).
  for (const table of tables) {
    for (let k = 1; k <= 5; k += 1) {
      let agree = 0;
      for (let code = 0; code < 4 ** k; code += 1) {
        const seen = Array.from({ length: k }, (_, i) => table[Math.floor(code / 4 ** i) % 4]);
        if (new Set(seen).size === 1) agree += 1;
      }
      expect(agree / 4 ** k).toBe(kind(table) ? 1 : 2 ** (1 - k));
    }
  }
  expect(2 ** (1 - 5)).toBe(1 / 16);
});

test('preparation has equal probabilities and a negative ancilla half', () => {
  const state = stateAtCursor('dj-prepare');
  expectValues(state.real, [1, 1, 1, 1, -1, -1, -1, -1].map((sign) => sign / Math.sqrt(8)));
  expectValues(probabilities(state), Array(8).fill(1 / 8));
  expect((1 / Math.sqrt(8)).toFixed(4)).toBe('0.3536');
});

test('kickback turns the control and leaves the ancilla and probabilities alone', () => {
  const xyz = (state: QuantumState, qubit: number) => {
    const { x, y, z } = blochVector(state, qubit);
    return [x, y, z];
  };
  const before = stateAtCursor('dj-prepare');
  const after = stateAtCursor('dj-kickback');
  expectValues(xyz(before, 0), [1, 0, 0]);
  expectValues(xyz(after, 0), [-1, 0, 0]);
  for (const state of [before, after]) {
    expectValues(xyz(state, 1), [1, 0, 0]);
    expectValues(xyz(state, 2), [-1, 0, 0]);
  }
  expectValues(probabilities(after), Array(8).fill(1 / 8));
});

test('displayed results match the text', () => {
  expectValues(probabilities(stateAtCursor('dj-constant')), [0.5, 0, 0, 0, 0.5, 0, 0, 0]);
  expectValues(inputs(stateAtCursor('dj-constant')), certain(0));
  expectValues(inputs(stateAtCursor('dj-balanced')), certain(1));
  expectValues(inputs(stateAtCursor('dj-parity')), certain(3));
  expectValues(inputs(stateAtCursor('dj-limits')), Array(4).fill(1 / 4));
  // f = x0 AND x1 through cz: the 00 input amplitude is 1/2, split over the ancilla.
  const broken = stateAtCursor('dj-limits');
  expectValues([broken.real[0], broken.real[4]], [0.5 / Math.SQRT2, -0.5 / Math.SQRT2]);
});

test('the task accepts correct oracles and rejects everything else', () => {
  const step = lesson.steps.find((item) => item.task);
  if (!step?.task) throw new Error('missing task');
  const { check, solution } = step.task;
  expect(check(step.circuit)).toBe(false);
  expectValues(inputs(runCircuit(step.circuit)), certain(0));
  expect(check(solution)).toBe(true);
  expectValues(inputs(runCircuit(solution)), certain(3));

  for (const { name, table, gates } of oracles) {
    expect(check(full(...gates)), name).toBe(table.join('') === '1001');
  }

  const accepted: Record<string, Circuit> = {
    'gates in another order': full(not, x1, x0),
    'flipped input': full(one('X', 0), x0, one('X', 0), x1),
    'cx built from cz': full(one('H', 2), two('CZ', 0, 2), one('H', 2), x1, not),
    'parity computed on an input, then undone': full(two('CX', 0, 1), x1, two('CX', 0, 1), not),
    'reordered outer gates': circuit(one('H', 1), one('X', 2), one('H', 0), one('H', 2), x0, x1, not, one('H', 1), one('H', 0)),
  };
  for (const [name, value] of Object.entries(accepted)) expect(check(validateCircuit(value)), name).toBe(true);

  const rejected: Record<string, Circuit> = {
    empty: circuit(),
    'only the oracle': circuit(x0, x1, not),
    'no final h': circuit(...prepare, x0, x1, not),
    'final h twice on q0': circuit(...prepare, x0, x1, not, one('H', 0), one('H', 0)),
    'ancilla not prepared': circuit(one('H', 0), one('H', 1), x0, x1, not, ...recombine),
    'ancilla prepared in the wrong order': circuit(one('H', 2), one('X', 2), one('H', 0), one('H', 1), x0, x1, not, ...recombine),
    'phase gates, not a bit oracle': full(one('Z', 0), one('Z', 1)),
    'input-dependent phase': full(x0, x1, not, one('S', 0)),
    'input register changed': full(x0, x1, not, one('X', 0)),
    'superposition left behind': full(x0, x1, not, one('H', 2)),
    'extra qubit': { ...solution, numQubits: 4 },
    'too few qubits': { numQubits: 2, operations: [one('H', 0), one('H', 1)] },
  };
  for (const [name, value] of Object.entries(rejected)) expect(check(validateCircuit(value)), name).toBe(false);
});
