import { expect, test } from '@playwright/test';
import grover from '../../src/playground/lessons/grover';
import { validateCircuit } from '../../src/playground/model/circuit';
import { probabilities, runCircuit, runPrefixes } from '../../src/playground/sim/simulator';
import type { Circuit, GateOp, LessonStep, QuantumState } from '../../src/playground/types';
import { MAX_OPERATIONS } from '../../src/playground/types';

const TOLERANCE = 1e-12;

const single = (name: 'H' | 'X' | 'Z', target: number): GateOp => ({ name, target, control: null, angle: null });
const cz: GateOp = { name: 'CZ', target: 1, control: 0, angle: null };
const two = (...operations: GateOp[]): Circuit => ({ numQubits: 2, operations });

function step(id: string): LessonStep {
  const found = grover.steps.find(item => item.id === id);
  if (!found) throw new Error(`missing step ${id}`);
  return found;
}

const mathOf = (id: string) => step(id).body.filter(item => item.kind === 'math').map(item => item.text).join('\n');
const proseOf = (id: string) => step(id).body.map(item => item.text).join('\n');
const atCursor = (id: string) => runPrefixes(step(id).circuit)[step(id).cursor];

function expectReal(state: QuantumState, expected: readonly number[]): void {
  expect(state.real.length).toBe(expected.length);
  expected.forEach((value, index) => {
    expect(Math.abs(state.real[index] - value), `real ${index}`).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(state.imag[index]), `imag ${index}`).toBeLessThanOrEqual(TOLERANCE);
  });
}

function expectClose(actual: number, expected: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(TOLERANCE);
}

// column j is the circuit's output for basis state j.
function columns(numQubits: number, operations: readonly GateOp[]): QuantumState[] {
  return Array.from({ length: 1 << numQubits }, (_, index) => {
    const real = new Float64Array(1 << numQubits);
    real[index] = 1;
    return runCircuit({ numQubits, operations }, { numQubits, real, imag: new Float64Array(1 << numQubits) });
  });
}

function expectRealUnitary(numQubits: number, ops: readonly GateOp[], entry: (row: number, column: number) => number): void {
  columns(numQubits, ops).forEach((state, column) =>
    expectReal(state, Array.from({ length: 1 << numQubits }, (_, row) => entry(row, column))));
}

const flips = (marked: number) => (row: number, column: number) => (row !== column ? 0 : row === marked ? -1 : 1);
// I - 2|s><s|, the reflection about the mean times -1.
const negativeReflection = (size: number) => (row: number, column: number) => (row === column ? 1 : 0) - 2 / size;
const withMarked = (marked: number, value: number, other: number) =>
  Array.from({ length: 8 }, (_, index) => (index === marked ? value : other));

test('the lesson has 8 to 10 well-formed steps', () => {
  expect(grover.id).toBe('grover');
  expect(grover.steps.length).toBeGreaterThanOrEqual(8);
  expect(grover.steps.length).toBeLessThanOrEqual(10);
  expect(new Set(grover.steps.map(item => item.id)).size).toBe(grover.steps.length);
  for (const item of grover.steps) {
    expect(validateCircuit(item.circuit)).toEqual(item.circuit);
    expect(Number.isInteger(item.cursor)).toBe(true);
    expect(item.cursor).toBeGreaterThanOrEqual(0);
    expect(item.cursor).toBeLessThanOrEqual(item.circuit.operations.length);
    expect(item.title).not.toBe('');
    expect(item.body.length).toBeGreaterThan(0);
  }
  expect(JSON.stringify(grover)).not.toContain('\u2014');
});

test('two-qubit superposition is uniform and the oracle changes only a sign', () => {
  expectReal(atCursor('grover-superposition'), [0.5, 0.5, 0.5, 0.5]);
  expectReal(atCursor('grover-oracle'), [0.5, 0.5, 0.5, -0.5]);
  expectReal(atCursor('grover-mean'), [0.5, 0.5, 0.5, -0.5]);
  for (const value of probabilities(atCursor('grover-oracle'))) expectClose(value, 0.25);
  expectRealUnitary(2, step('grover-oracle').circuit.operations.slice(2), flips(3));
});

test('two-qubit diffusion reflects about the mean up to a global minus sign', () => {
  const { circuit, cursor } = step('grover-diffusion');
  expect(cursor).toBe(circuit.operations.length);
  expect(circuit.operations.slice(3).map(op => op.name)).toEqual(['H', 'H', 'X', 'X', 'CZ', 'X', 'X', 'H', 'H']);
  expectRealUnitary(2, circuit.operations.slice(3), negativeReflection(4));

  const marked = [0.5, 0.5, 0.5, -0.5];
  const mean = marked.reduce((sum, value) => sum + value, 0) / 4;
  expect(mean).toBe(0.25);
  expect(marked.map(value => 2 * mean - value)).toEqual([0, 0, 0, 1]);
  expectReal(atCursor('grover-diffusion'), [0, 0, 0, -1]);
  expectClose(probabilities(atCursor('grover-diffusion'))[3], 1);
});

test('the ccz is exact and uses the gates the lesson lists', () => {
  const { circuit, cursor } = step('grover-three-qubits');
  expect(cursor).toBe(circuit.operations.length);
  const oracle = circuit.operations.slice(3);
  const ccz = oracle.slice(1, -1);
  expect(ccz).toHaveLength(13);
  expect(ccz.filter(op => op.name === 'CX')).toHaveLength(6);
  expect(ccz.filter(op => op.name === 'RZ' && op.angle === -Math.PI / 4)).toHaveLength(3);
  expect(ccz.filter(op => op.name === 'RZ' && op.angle === Math.PI / 4)).toHaveLength(3);
  expect(ccz.filter(op => op.name === 'T')).toHaveLength(1);
  expectRealUnitary(3, ccz, flips(0b111));
  expectRealUnitary(3, oracle, flips(0b101));

  const h = 1 / Math.sqrt(8);
  expectReal(atCursor('grover-three-qubits'), withMarked(0b101, -h, h));
  for (const value of probabilities(atCursor('grover-three-qubits'))) expectClose(value, 1 / 8);
});

test('the xor identity behind the ccz holds for every input', () => {
  for (let bits = 0; bits < 8; bits += 1) {
    const [a, b, c] = [bits & 1, (bits >> 1) & 1, (bits >> 2) & 1];
    expect(a + b + c - (a ^ b) - (a ^ c) - (b ^ c) + (a ^ b ^ c)).toBe(4 * a * b * c);
  }
});

const ITERATIONS = [
  { id: 'grover-one-iteration', count: 1, marked: 0.78125, other: 0.03125, shown: ['= 6.25/8 = 0.78125', '= 0.25/8 = 0.03125'] },
  { id: 'grover-two-iterations', count: 2, marked: 0.9453125, other: 0.0078125, shown: ['= 121/128 = 0.9453125', '= 1/128 = 0.0078125'] },
  { id: 'grover-overshoot', count: 3, marked: 0.330078125, other: (1 - 0.330078125) / 7, shown: ['= 169/512 = 0.330078125'] },
] as const;

for (const { id, count, marked, other, shown } of ITERATIONS) {
  test(`three qubits after ${count} iteration(s) give probability ${marked}`, () => {
    const { circuit, cursor } = step(id);
    expect(cursor).toBe(circuit.operations.length);
    expect(circuit.operations).toHaveLength(3 + 40 * count);
    expect(circuit.operations.length).toBeLessThanOrEqual(MAX_OPERATIONS);
    const actual = probabilities(atCursor(id));
    withMarked(0b101, marked, other).forEach((value, index) => expectClose(actual[index], value));
    expectClose(marked, Math.sin((2 * count + 1) * Math.asin(1 / Math.sqrt(8))) ** 2);
    for (const line of shown) expect(mathOf(id)).toContain(line);
  });
}

test('three-qubit diffusion reflects about the mean and flips the global sign', () => {
  const { circuit } = step('grover-one-iteration');
  expectRealUnitary(3, circuit.operations.slice(18), negativeReflection(8));
  const h = 1 / Math.sqrt(8);
  expectReal(atCursor('grover-one-iteration'), withMarked(0b101, -2.5 * h, -0.5 * h));
  expectClose((7 * h - h) / 8, 0.75 * h);
});

test('printed fractions, angles and query counts are right', () => {
  expect(121 / 128).toBe(0.9453125);
  expect(169 / 512).toBe(0.330078125);
  expect(((1 - 121 / 128) * 100).toFixed(1)).toBe('5.5');
  const degrees = (Math.asin(1 / Math.sqrt(8)) * 180) / Math.PI;
  expect(degrees.toFixed(1)).toBe('20.7');
  expect((5 * degrees).toFixed(1)).toBe('103.5');
  expect((7 * degrees).toFixed(1)).toBe('144.9');
  expect(Math.round((Math.PI / 4) * Math.sqrt(1_000_000))).toBe(785);
  expect(proseOf('grover-two-iterations')).toContain('5.5%');
  for (const value of ['20.7°', '103.5°', '144.9°']) expect(proseOf('grover-overshoot')).toContain(value);
  for (const value of ['785', '500,000', '(π/4)√N', 'N/2', 'quadratic, not exponential', 'recognise the answer']) {
    expect(proseOf('grover-cost')).toContain(value);
  }
});

function theTask() {
  const { task, circuit } = step('grover-mark-another');
  if (!task) throw new Error('missing task');
  return { task, start: circuit };
}

test('the task solution finds |01> and the start does not already pass', () => {
  const { task, start } = theTask();
  expect(validateCircuit(task.solution)).toEqual(task.solution);
  expect(task.check(task.solution)).toBe(true);
  expectReal(runCircuit(task.solution), [0, -1, 0, 0]);
  expect(task.check(start)).toBe(false);
  expect(grover.steps.filter(item => item.task)).toHaveLength(1);
});

test('the task accepts any correct oracle and rejects shortcuts', () => {
  const { task, start } = theTask();
  const opening = start.operations.slice(0, 2);
  const diffusion = start.operations.slice(3);
  const search = (...oracle: GateOp[]) => two(...opening, ...oracle, ...diffusion);

  // z on q0 marks both items with q0 = 1; cz then removes the mark from |11>.
  expect(task.check(search(single('Z', 0), cz))).toBe(true);
  expect(task.check(search(cz, single('Z', 0)))).toBe(true);
  expect(task.check(two(opening[1], opening[0], single('X', 1), cz, single('X', 1), ...diffusion))).toBe(true);

  const wrong: Record<string, Circuit> = {
    empty: two(),
    'prepares the answer directly': two(single('X', 0)),
    'moves the answer after the search': two(...start.operations, single('X', 1)),
    'marks |10>': search(single('X', 0), cz, single('X', 0)),
    'marks |00>': search(single('X', 0), single('X', 1), cz, single('X', 0), single('X', 1)),
    'x not undone': search(single('X', 1), cz),
    'no oracle': search(),
    'no diffusion': two(...opening, single('X', 1), cz, single('X', 1)),
    'no superposition': two(single('X', 1), cz, single('X', 1), ...diffusion),
    'marked twice': search(...task.solution.operations.slice(2, 5), ...task.solution.operations.slice(2, 5)),
    'three qubits': { numQubits: 3, operations: task.solution.operations },
  };
  for (const [name, circuit] of Object.entries(wrong)) expect(task.check(circuit), name).toBe(false);
});

test('the task says that the oracle itself is judged, since one x reaches |01> too', () => {
  const { task, start } = theTask();
  const oneX = two(...start.operations.slice(0, 3), single('X', 1), ...start.operations.slice(3));
  expectReal(runCircuit(oneX), [0, -1, 0, 0]);
  expect(task.check(oneX)).toBe(false);
  expect(task.prompt).toContain('The check looks at the oracle itself');
  expect(task.prompt).toContain('it must return that same state, with a minus sign only for |01⟩');
});

test('checking does not change the circuit', () => {
  const { task } = theTask();
  const before = JSON.stringify(task.solution);
  task.check(task.solution);
  expect(JSON.stringify(task.solution)).toBe(before);
});
