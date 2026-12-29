import { expect, test } from '@playwright/test';
import bell from '../../src/playground/lessons/bell';
import { validateCircuit } from '../../src/playground/model/circuit';
import { blochLength, blochVectors } from '../../src/playground/sim/bloch';
import { fidelity, normSquared, probabilities, runCircuit } from '../../src/playground/sim/simulator';
import type { Circuit, GateOp, QuantumState, SingleGateName } from '../../src/playground/types';

const r = Math.SQRT1_2;
const TOLERANCE = 1e-12;
const g = (name: SingleGateName, target: number, angle: number | null = null): GateOp => ({ name, target, control: null, angle });
const cx = (control: number, target: number): GateOp => ({ name: 'CX', target, control, angle: null });
const cz = (control: number, target: number): GateOp => ({ name: 'CZ', target, control, angle: null });
const pair = (...operations: GateOp[]): Circuit => ({ numQubits: 2, operations });

function step(id: string) {
  const found = bell.steps.find(item => item.id === id);
  if (!found) throw new Error(`missing step ${id}`);
  return found;
}

const at = (id: string, cursor = step(id).cursor): QuantumState => {
  const { circuit } = step(id);
  return runCircuit({ ...circuit, operations: circuit.operations.slice(0, cursor) });
};

const after = (state: QuantumState, ...operations: GateOp[]) =>
  runCircuit({ numQubits: state.numQubits, operations }, state);

function expectNumbers(actual: ArrayLike<number>, expected: readonly number[]) {
  expect(actual.length).toBe(expected.length);
  expected.forEach((value, index) => expect(Math.abs(actual[index] - value), `index ${index}`).toBeLessThanOrEqual(TOLERANCE));
}

function expectState(state: QuantumState, real: readonly number[]) {
  expectNumbers(state.real, real);
  expectNumbers(state.imag, real.map(() => 0));
}

// probability that one qubit reads 1.
const marginal = (state: QuantumState, qubit: number) =>
  probabilities(state).reduce((sum, value, index) => sum + ((index >> qubit) & 1 ? value : 0), 0);
const agreement = (state: QuantumState) => probabilities(state)[0] + probabilities(state)[3];

const expectArrows = (state: QuantumState, expected: readonly (readonly number[])[]) =>
  blochVectors(state).forEach((v, qubit) => expectNumbers([v.x, v.y, v.z], expected[qubit]));

test('steps are well formed', () => {
  expect(bell.id).toBe('bell');
  expect(bell.steps.length).toBe(8);
  expect(new Set(bell.steps.map(item => item.id)).size).toBe(bell.steps.length);
  for (const item of bell.steps) {
    expect(validateCircuit(item.circuit)).toEqual(item.circuit);
    expect(Number.isInteger(item.cursor)).toBe(true);
    expect(item.cursor).toBeGreaterThanOrEqual(0);
    expect(item.cursor).toBeLessThanOrEqual(item.circuit.operations.length);
    if (item.task) expect(validateCircuit(item.task.solution)).toEqual(item.task.solution);
  }
  expect(bell.steps.filter(item => item.task).map(item => item.id)).toEqual(['bell-build', 'bell-singlet']);
  expect(JSON.stringify(bell)).not.toContain('\u2014');
});

test('one qubit: equal odds, unit arrow along +x, second H restores |0⟩', () => {
  const state = at('bell-one-qubit');
  expectState(state, [r, r]);
  expect(state.real[0].toFixed(3)).toBe('0.707');
  expectNumbers(probabilities(state), [1 / 2, 1 / 2]);
  expectArrows(state, [[1, 0, 0]]);
  expectState(after(state, g('H', 0)), [1, 0]);
});

test('|+⟩ is defined, and tied to +x, before any lesson uses it', () => {
  const [first] = bell.steps;
  const copy = first.body.map(block => block.text).join('\n');
  expect(copy).toContain('H|0⟩ = (|0⟩ + |1⟩)/√2 = |+⟩');
  expect(copy).toContain('along +x, the direction labelled |+⟩');
  expect(copy).toContain('|0⟩ (+z)');
});

test('predict: the stated state before CX and the revealed one after it', () => {
  expectState(at('bell-predict'), [r, r, 0, 0]);
  expect(step('bell-predict').circuit.operations[1]).toEqual(cx(0, 1));
  expectState(at('bell-predict', 2), [r, 0, 0, r]);
});

test('correlated: only 00 and 11, and gates on q0 leave the odds of q1 alone', () => {
  const state = at('bell-correlated');
  expectState(state, [r, 0, 0, r]);
  expectNumbers(probabilities(state), [1 / 2, 0, 0, 1 / 2]);
  expectNumbers([agreement(state)], [1]);
  const locals = [g('X', 0), g('Y', 0), g('Z', 0), g('H', 0), g('S', 0), g('T', 0), g('RX', 0, 0.7), g('RY', 0, 1.9), g('RZ', 0, -2.3)];
  for (const op of locals) expectNumbers([marginal(after(state, op), 1)], [1 / 2]);
});

test('product: same single-qubit odds as Φ+, different joint odds', () => {
  const product = at('bell-product');
  const phiPlus = at('bell-correlated');
  expectState(product, [1 / 2, 1 / 2, 1 / 2, 1 / 2]);
  expectNumbers(probabilities(product), [1 / 4, 1 / 4, 1 / 4, 1 / 4]);
  for (const qubit of [0, 1]) expectNumbers([marginal(product, qubit), marginal(phiPlus, qubit)], [1 / 2, 1 / 2]);
  expectNumbers([agreement(product), agreement(phiPlus)], [1 / 2, 1]);
  // a two-qubit pure state is a product exactly when this determinant is zero.
  const determinant = ({ real }: QuantumState) => real[0] * real[3] - real[1] * real[2];
  expectNumbers([determinant(product), determinant(phiPlus)], [0, 1 / 2]);
});

test('arrows: unit length for the product, zero for Φ+, and +x and +z before CX', () => {
  expectArrows(at('bell-product'), [[1, 0, 0], [1, 0, 0]]);
  expectArrows(at('bell-arrows'), [[0, 0, 0], [0, 0, 0]]);
  expectNumbers(blochVectors(at('bell-arrows')).map(blochLength), [0, 0]);
  expectArrows(at('bell-arrows', 1), [[1, 0, 0], [0, 0, 1]]);
  expectNumbers([normSquared(at('bell-arrows'))], [1]);
});

test('four states: each step matches the text and every arrow stays at zero', () => {
  const states = [2, 3, 4, 5].map(cursor => at('bell-four-states', cursor));
  const [phiPlus, phiMinus, restored, psiPlus] = states;
  expect(step('bell-four-states').cursor).toBe(2);
  expect(step('bell-four-states').circuit.operations.length).toBe(5);
  expectState(phiPlus, [r, 0, 0, r]);
  expectState(phiMinus, [r, 0, 0, -r]);
  expectState(restored, [r, 0, 0, r]);
  expectState(psiPlus, [0, r, r, 0]);
  const psiMinus = after(phiPlus, g('Z', 0), g('X', 0));
  expectState(psiMinus, [0, r, -r, 0]);
  for (const state of [...states, psiMinus]) expectArrows(state, [[0, 0, 0], [0, 0, 0]]);

  expectNumbers(probabilities(phiMinus), [...probabilities(phiPlus)]);
  expectNumbers([fidelity(phiPlus, phiMinus)], [0]);
  const both = [g('H', 0), g('H', 1)];
  expectNumbers([agreement(after(phiPlus, ...both)), agreement(after(phiMinus, ...both))], [1, 0]);
});

test('build task judges the state, not the gate list', () => {
  const { task, circuit } = step('bell-build');
  expect(circuit.operations).toEqual([]);
  expect(task!.check(circuit)).toBe(false);
  expectState(runCircuit(task!.solution), [r, 0, 0, r]);
  const right = [
    task!.solution,
    pair(g('H', 1), cx(1, 0)),
    pair(g('H', 0), g('H', 1), cz(0, 1), g('H', 1)),
    pair(g('RY', 0, Math.PI / 2), cx(0, 1)),
    // RZ(2π) is −I, so this is Φ+ with a global phase.
    pair(g('H', 0), cx(0, 1), g('RZ', 0, 2 * Math.PI)),
  ];
  for (const candidate of right) expect(task!.check(candidate), JSON.stringify(candidate)).toBe(true);
  const wrong = [
    pair(g('H', 0)),
    pair(cx(0, 1), g('H', 0)),
    pair(g('H', 0), cx(1, 0)),
    pair(g('H', 0), g('H', 1)),
    pair(g('H', 0), cx(0, 1), g('Z', 0)),
    pair(g('H', 0), cx(0, 1), g('X', 0)),
    pair(g('H', 0), cx(0, 1), g('S', 0)),
    pair(g('RY', 0, Math.PI / 2 + 0.001), cx(0, 1)),
    { numQubits: 1, operations: [g('H', 0)] },
    { numQubits: 3, operations: [g('H', 0), cx(0, 1)] },
  ];
  for (const candidate of wrong) expect(task!.check(candidate), JSON.stringify(candidate)).toBe(false);
});

test('Ψ− task accepts either overall sign and rejects the other Bell states', () => {
  const { task, circuit } = step('bell-singlet');
  const prefix = [g('H', 0), cx(0, 1)];
  expect(circuit).toEqual(pair(...prefix));
  expectState(at('bell-singlet'), [r, 0, 0, r]);
  expect(task!.check(circuit)).toBe(false);
  expectState(runCircuit(task!.solution), [0, r, -r, 0]);
  const negative = pair(...prefix, g('X', 0), g('Z', 0));
  expectState(runCircuit(negative), [0, -r, r, 0]);
  const right = [
    task!.solution,
    negative,
    pair(...prefix, g('Y', 0)),
    pair(...prefix, g('Z', 1), g('X', 0)),
    pair(g('X', 0), g('X', 1), ...prefix),
  ];
  for (const candidate of right) expect(task!.check(candidate), JSON.stringify(candidate)).toBe(true);
  const wrong = [
    pair(),
    pair(...prefix, g('Z', 0)),
    pair(...prefix, g('X', 0)),
    pair(...prefix, g('X', 0), g('S', 0)),
    pair(...prefix, g('X', 0), g('X', 1)),
    pair(g('X', 0)),
    { numQubits: 3, operations: task!.solution.operations },
  ];
  for (const candidate of wrong) expect(task!.check(candidate), JSON.stringify(candidate)).toBe(false);
});
