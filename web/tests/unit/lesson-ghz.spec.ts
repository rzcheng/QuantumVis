import { expect, test } from '@playwright/test';
import ghz from '../../src/playground/lessons/ghz';
import { validateCircuit } from '../../src/playground/model/circuit';
import { blochLength, blochVector, blochVectors } from '../../src/playground/sim/bloch';
import { fidelity, normSquared, probabilities, runCircuit, runPrefixes } from '../../src/playground/sim/simulator';
import type { BlochVector, Circuit, GateOp, LessonStep, QuantumState } from '../../src/playground/types';

const TOL = 1e-12;
const R = Math.SQRT1_2;
const op = (name: GateOp['name'], target: number, control: number | null = null, angle: number | null = null): GateOp => ({
  name,
  target,
  control,
  angle,
});
const of = (numQubits: number, ...operations: GateOp[]): Circuit => ({ numQubits, operations });
const chain = [op('H', 0), op('CX', 1, 0), op('CX', 2, 1)];
const fanOut = [op('H', 0), op('CX', 1, 0), op('CX', 2, 0)];
const GHZ = of(3, ...chain);

function step(id: string): LessonStep {
  const found = ghz.steps.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing step ${id}`);
  return found;
}

function near(actual: number, expected: number, what = 'value'): void {
  expect(Math.abs(actual - expected), `${what}: ${actual} vs ${expected}`).toBeLessThanOrEqual(TOL);
}

// every amplitude is checked; labels absent from `expected` must be zero.
function amplitudes(state: QuantumState, expected: Record<string, readonly [number, number]>): void {
  for (let index = 0; index < 2 ** state.numQubits; index += 1) {
    const label = index.toString(2).padStart(state.numQubits, '0');
    const [re, im] = expected[label] ?? [0, 0];
    near(state.real[index]!, re, `re ${label}`);
    near(state.imag[index]!, im, `im ${label}`);
  }
}

function arrow(actual: BlochVector, x: number, y: number, z: number): void {
  near(actual.x, x, 'x');
  near(actual.y, y, 'y');
  near(actual.z, z, 'z');
}

type Matrix = [number, number][][];

// partial trace straight from the definition, independent of sim/bloch.
function reduced(state: QuantumState, keep: readonly number[]): Matrix {
  const size = 2 ** keep.length;
  const rho: Matrix = Array.from({ length: size }, () => Array.from({ length: size }, () => [0, 0] as [number, number]));
  const mask = keep.reduce((bits, qubit) => bits | (1 << qubit), 0);
  const local = (index: number) => keep.reduce((value, qubit, bit) => value | (((index >> qubit) & 1) << bit), 0);
  const count = 2 ** state.numQubits;
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < count; j += 1) {
      if ((i & ~mask) !== (j & ~mask)) continue;
      const cell = rho[local(i)]![local(j)]!;
      const [a, b, c, d] = [state.real[i]!, state.imag[i]!, state.real[j]!, state.imag[j]!];
      cell[0] += a * c + b * d;
      cell[1] += b * c - a * d;
    }
  }
  return rho;
}

function matrixIs(rho: Matrix, expected: readonly (readonly number[])[]): void {
  expected.forEach((row, i) =>
    row.forEach((value, j) => {
      near(rho[i]![j]![0], value, `re rho[${i}][${j}]`);
      near(rho[i]![j]![1], 0, `im rho[${i}][${j}]`);
    }),
  );
}

// ⟨X⊗X⟩ is the sum of the antidiagonal.
const xx = (rho: Matrix) => rho[0]![3]![0] + rho[1]![2]![0] + rho[2]![1]![0] + rho[3]![0]![0];

const MIXTURE = [
  [0.5, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
  [0, 0, 0, 0.5],
];
const PAIRS = [
  [0, 1],
  [0, 2],
  [1, 2],
];

test('lesson structure is valid', () => {
  expect(ghz.id).toBe('ghz');
  expect(ghz.steps.length).toBeGreaterThanOrEqual(6);
  expect(ghz.steps.length).toBeLessThanOrEqual(8);
  expect(new Set(ghz.steps.map(({ id }) => id)).size).toBe(ghz.steps.length);
  for (const { id, circuit, cursor, task, title, body } of ghz.steps) {
    expect(validateCircuit(circuit), id).toEqual(circuit);
    expect(Number.isInteger(cursor) && cursor >= 0 && cursor <= circuit.operations.length, id).toBe(true);
    near(normSquared(runCircuit(circuit)), 1, `${id} norm`);
    if (task) expect(validateCircuit(task.solution), id).toEqual(task.solution);
    const copy = [title, ...body.map((part) => part.text), task?.prompt ?? '', task?.hint ?? ''].join(' ');
    expect(copy, id).not.toContain('\u2014');
  }
  expect(ghz.steps.filter(({ task }) => task).map(({ id }) => id)).toEqual([
    'ghz-extend-bell',
    'ghz-phase-kick',
    'ghz-four-qubits',
  ]);
});

test('tasks accept the solution and reject the starting circuit', () => {
  for (const { id, circuit, task } of ghz.steps) {
    if (!task) continue;
    expect(task.check(task.solution), `${id} solution`).toBe(true);
    expect(task.check(circuit), `${id} start`).toBe(false);
    expect(task.check(of(circuit.numQubits)), `${id} empty`).toBe(false);
    expect(task.check(of(1)), `${id} one qubit`).toBe(false);
  }
});

test('extend step: bell pair with q2 untouched, one cx on q2 finishes it', () => {
  const { circuit, task } = step('ghz-extend-bell');
  const start = runCircuit(circuit);
  amplitudes(start, { '000': [R, 0], '011': [R, 0] });
  arrow(blochVector(start, 2), 0, 0, 1);
  amplitudes(runCircuit(task!.solution), { '000': [R, 0], '111': [R, 0] });
  expect(task!.solution.operations).toHaveLength(circuit.operations.length + 1);
  // both controls named in the hint work, and any gate list reaching the state is accepted.
  expect(task!.check(of(3, ...fanOut))).toBe(true);
  expect(task!.check(of(3, op('H', 2), op('CX', 0, 2), op('CX', 1, 2)))).toBe(true);
  expect(task!.check(of(3, ...chain, op('RZ', 0, null, 2 * Math.PI)))).toBe(true); // global phase −1
  // wrong: sign flipped, uncorrelated q2, cx reversed, right idea on four qubits.
  expect(task!.check(of(3, ...chain, op('Z', 0)))).toBe(false);
  expect(task!.check(of(3, op('H', 0), op('CX', 1, 0), op('H', 2)))).toBe(false);
  expect(task!.check(of(3, op('H', 0), op('CX', 1, 0), op('CX', 1, 2)))).toBe(false);
  expect(task!.check(of(4, ...chain))).toBe(false);
});

test('layout step: chain and fan-out agree on this input but not as operations', () => {
  const { circuit } = step('ghz-chain-fan-out');
  expect(circuit.operations).toEqual(fanOut);
  const left = runCircuit(GHZ);
  const right = runCircuit(circuit);
  expect(Array.from(right.real)).toEqual(Array.from(left.real));
  expect(Array.from(right.imag)).toEqual(Array.from(left.imag));
  const from = (prepare: number, cxs: GateOp[]) => runCircuit(of(3, op('X', prepare), ...cxs));
  amplitudes(from(0, chain.slice(1)), { '111': [1, 0] });
  amplitudes(from(0, fanOut.slice(1)), { '111': [1, 0] });
  amplitudes(from(1, chain.slice(1)), { '110': [1, 0] });
  amplitudes(from(1, fanOut.slice(1)), { '010': [1, 0] });
});

test('bloch step: arrows collapse in the order described', () => {
  const { circuit, cursor } = step('ghz-bloch-zero');
  expect(cursor).toBe(1);
  const [, afterH, afterFirst, afterSecond] = runPrefixes(circuit).map(blochVectors);
  arrow(afterH![0]!, 1, 0, 0);
  arrow(afterFirst![0]!, 0, 0, 0);
  arrow(afterFirst![1]!, 0, 0, 0);
  arrow(afterFirst![2]!, 0, 0, 1);
  for (const vector of afterSecond!) arrow(vector, 0, 0, 0);
  // single-qubit matrix I/2: every axis gives 1/2.
  for (const qubit of [0, 1, 2]) matrixIs(reduced(runCircuit(circuit), [qubit]), [[0.5, 0], [0, 0.5]]);
});

test('partial step: weights 3/4 and 1/4, arrows of length 1/2 along +z', () => {
  const state = runCircuit(step('ghz-partial').circuit);
  amplitudes(state, { '000': [Math.sqrt(3) / 2, 0], '111': [0.5, 0] });
  near(probabilities(state)[0]!, 0.75);
  near(probabilities(state)[7]!, 0.25);
  for (const vector of blochVectors(state)) arrow(vector, 0, 0, 0.5);
});

test('trace-out step: every pair is the 00/11 mixture, unlike a bell pair', () => {
  const state = runCircuit(step('ghz-trace-out').circuit);
  for (const pair of PAIRS) {
    const rho = reduced(state, pair);
    // diagonal in the product basis, hence separable.
    matrixIs(rho, MIXTURE);
    near(xx(rho), 0, 'mixture xx');
  }
  const bell = reduced(runCircuit(of(2, op('H', 0), op('CX', 1, 0))), [0, 1]);
  matrixIs(bell, [
    [0.5, 0, 0, 0.5],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0.5, 0, 0, 0.5],
  ]);
  near(xx(bell), 1, 'bell xx');
});

test('w step: amplitudes, arrows and entangled pairs', () => {
  const { circuit, cursor } = step('ghz-w-state');
  expect(cursor).toBe(circuit.operations.length);
  const state = runCircuit(circuit);
  const a = 1 / Math.sqrt(3);
  amplitudes(state, { '001': [a, 0], '010': [a, 0], '100': [a, 0] });
  for (const index of [1, 2, 4]) near(probabilities(state)[index]!, 1 / 3);
  for (const vector of blochVectors(state)) {
    arrow(vector, 0, 0, 1 / 3);
    near(blochLength(vector), 1 / 3);
  }
  near(fidelity(state, runCircuit(GHZ)), 0, 'overlap with ghz');
  const third = 1 / 3;
  for (const pair of PAIRS) {
    const rho = reduced(state, pair);
    matrixIs(rho, [
      [third, 0, 0, 0],
      [0, third, third, 0],
      [0, third, third, 0],
      [0, 0, 0, 0],
    ]);
    // ppt test: the partial transpose moves the coherence into the {00, 11} block,
    // whose determinant is negative, so the pair is entangled.
    const determinant = rho[0]![0]![0] * rho[3]![3]![0] - rho[1]![2]![0] ** 2;
    near(determinant, -1 / 9, 'ppt determinant');
  }
});

test('phase step: z or rz on any one qubit gives one state, readable after h on all', () => {
  const { circuit, task } = step('ghz-phase-kick');
  amplitudes(runCircuit(circuit), { '000': [R, 0], '111': [-R, 0] });
  const plus = runCircuit(GHZ);
  for (const qubit of [0, 1, 2]) {
    amplitudes(runCircuit(of(3, ...chain, op('Z', qubit))), { '000': [R, 0], '111': [-R, 0] });
    near(fidelity(runCircuit(of(3, ...chain, op('RZ', qubit, null, Math.PI))), runCircuit(circuit)), 1, 'rz(pi) is z');
    for (const phi of [-2.1, 0.37, Math.PI / 2, 3]) {
      const kicked = runCircuit(of(3, ...chain, op('RZ', qubit, null, phi)));
      const [c, s] = [R * Math.cos(phi / 2), R * Math.sin(phi / 2)];
      amplitudes(kicked, { '000': [c, -s], '111': [c, s] });
      probabilities(kicked).forEach((value, index) => near(value, probabilities(plus)[index]!));
      for (const vector of blochVectors(kicked)) arrow(vector, 0, 0, 0);
    }
  }
  const hs = [0, 1, 2].map((qubit) => op('H', qubit));
  const ones = (index: number) => [...index.toString(2)].filter((bit) => bit === '1').length;
  for (const [operations, parity] of [[chain, 0], [circuit.operations, 1]] as const) {
    probabilities(runCircuit(of(3, ...operations, ...hs))).forEach((value, index) =>
      near(value, ones(index) % 2 === parity ? 0.25 : 0, `parity ${index}`),
    );
  }

  amplitudes(runCircuit(task!.solution), { '000': [R, 0], '111': [0, R] });
  for (const qubit of [0, 1, 2]) {
    expect(task!.check(of(3, ...chain, op('S', qubit)))).toBe(true);
    expect(task!.check(of(3, ...chain, op('RZ', qubit, null, Math.PI / 2)))).toBe(true);
    expect(task!.check(of(3, ...chain, op('RZ', qubit, null, -Math.PI / 2)))).toBe(false);
    expect(task!.check(of(3, ...chain, op('T', qubit)))).toBe(false);
  }
  expect(task!.check(GHZ)).toBe(false);
  expect(task!.check(of(3, ...chain, op('S', 0), op('S', 1)))).toBe(false);
});

test('phase step: the text describes rz on the loaded circuit, where z has already added π', () => {
  const { circuit, body } = step('ghz-phase-kick');
  const prose = body.map((block) => block.text).join('\n');
  for (const phi of [-Math.PI / 2, 0.37, Math.PI / 2]) {
    const { real, imag } = runCircuit(of(3, ...circuit.operations, op('RZ', 0, null, phi)));
    const relative = Math.atan2(imag[7]! * real[0]! - real[7]! * imag[0]!, real[7]! * real[0]! + imag[7]! * imag[0]!);
    near(Math.cos(relative), Math.cos(Math.PI + phi));
    near(Math.sin(relative), Math.sin(Math.PI + phi));
  }
  expect(prose).toContain('adds φ to the relative phase');
  expect(prose).not.toContain('sets the relative phase');
  expect(prose).toContain('gives π + φ');
});

test('four-qubit step: two bell pairs share the zero arrows but not the state', () => {
  const { circuit, task } = step('ghz-four-qubits');
  const pairs = runCircuit(circuit);
  amplitudes(pairs, { '0000': [0.5, 0], '0011': [0.5, 0], '1100': [0.5, 0], '1111': [0.5, 0] });
  const solved = runCircuit(task!.solution);
  amplitudes(solved, { '0000': [R, 0], '1111': [R, 0] });
  for (const state of [pairs, solved]) for (const vector of blochVectors(state)) arrow(vector, 0, 0, 0);
  // the pairs share nothing: q0 q1 is a pure bell state on its own.
  matrixIs(reduced(pairs, [0, 1]), [
    [0.5, 0, 0, 0.5],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0.5, 0, 0, 0.5],
  ]);
  // the hint: swap h on q2 for a cx from either qubit of the first pair.
  for (const control of [0, 1]) {
    expect(task!.check(of(4, op('H', 0), op('CX', 1, 0), op('CX', 2, control), op('CX', 3, 2)))).toBe(true);
  }
  expect(task!.check(of(4, ...chain))).toBe(false);
  expect(task!.check(GHZ)).toBe(false);
  expect(task!.check(of(4, ...circuit.operations, op('CX', 2, 1)))).toBe(false);
});
