import { expect, test } from '@playwright/test';
import { applyFractionalGate } from '../../src/playground/sim/fractional';
import { applyGate, zeroState } from '../../src/playground/sim/simulator';
import type { GateName, GateOp, QuantumState } from '../../src/playground/types';

const TOLERANCE = 1e-12;
const QUBITS = 3;

function gate(name: GateName, target = 0, control: number | null = null, angle: number | null = null): GateOp {
  return { name, target, control, angle };
}

const GATES: readonly GateOp[] = [
  ...(['X', 'Y', 'Z', 'H', 'S', 'T'] as const).flatMap(name => [0, 1, 2].map(target => gate(name, target))),
  ...(['RX', 'RY', 'RZ'] as const).flatMap(name =>
    [0, Math.PI / 2, -2.3, Math.PI, 2 * Math.PI, 7.5].map((angle, i) => gate(name, i % QUBITS, null, angle)),
  ),
  ...(['CX', 'CZ'] as const).flatMap(name =>
    [[0, 1], [1, 0], [0, 2], [2, 0], [1, 2], [2, 1]].map(([control, target]) => gate(name, target, control)),
  ),
];
const label = (op: GateOp) => `${op.name} target ${op.target} control ${op.control} angle ${op.angle}`;

// mulberry32, so failures reproduce.
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function randomState(seed: number, numQubits = QUBITS): QuantumState {
  const next = random(seed);
  const size = 2 ** numQubits;
  const real = Float64Array.from({ length: size }, () => next() - 0.5);
  const imag = Float64Array.from({ length: size }, () => next() - 0.5);
  const norm = Math.sqrt(real.reduce((sum, re, i) => sum + re * re + imag[i] ** 2, 0));
  return { numQubits, real: real.map(v => v / norm), imag: imag.map(v => v / norm) };
}

function basisState(index: number, numQubits = QUBITS): QuantumState {
  const state = zeroState(numQubits);
  const real = new Float64Array(state.real.length);
  real[index] = 1;
  return { numQubits, real, imag: new Float64Array(real.length) };
}

// one assertion per case keeps the runner fast; Math.max propagates NaN, which then fails.
function worst(count: number, error: (index: number) => number): number {
  let max = 0;
  for (let i = 0; i < count; i++) max = Math.max(max, error(i));
  return max;
}

// largest componentwise difference; global phase counts.
function distance(a: QuantumState, b: QuantumState): number {
  if (a.real.length !== b.real.length) return Infinity;
  return worst(a.real.length, i => Math.hypot(a.real[i] - b.real[i], a.imag[i] - b.imag[i]));
}

function inner(a: QuantumState, b: QuantumState): [number, number] {
  let re = 0;
  let im = 0;
  for (let i = 0; i < a.real.length; i++) {
    re += a.real[i] * b.real[i] + a.imag[i] * b.imag[i];
    im += a.real[i] * b.imag[i] - a.imag[i] * b.real[i];
  }
  return [re, im];
}

const bits = (state: QuantumState) => [
  ...new BigUint64Array(state.real.slice().buffer),
  ...new BigUint64Array(state.imag.slice().buffer),
];

test('every fraction is unitary on the full basis', () => {
  for (const op of GATES) {
    for (let k = 0; k <= 32; k++) {
      const columns = Array.from({ length: 2 ** QUBITS }, (_, i) => applyFractionalGate(basisState(i), op, k / 32));
      const error = worst(columns.length ** 2, index => {
        const i = Math.floor(index / columns.length);
        const j = index % columns.length;
        const [re, im] = inner(columns[i], columns[j]);
        return Math.hypot(re - (i === j ? 1 : 0), im);
      });
      expect(error, `${label(op)} t=${k / 32}`).toBeLessThan(TOLERANCE);
    }
  }
});

test('fractions compose: U^a then U^b is U^(a+b)', () => {
  const next = random(7);
  const pairs = [[0.5, 0.5], [0.25, 0.75], [0, 0.4], [0.4, 0], [1, 0], [0, 1]];
  for (let i = 0; i < 20; i++) {
    const total = next();
    const a = total * next();
    pairs.push([a, total - a]);
  }
  GATES.forEach((op, seed) => {
    const state = randomState(seed + 1);
    for (const [a, b] of pairs) {
      const split = applyFractionalGate(applyFractionalGate(state, op, a), op, b);
      expect(distance(split, applyFractionalGate(state, op, a + b)), `${label(op)} ${a}+${b}`).toBeLessThan(TOLERANCE);
    }
  });
});

test('endpoints are exact and the input is never modified', () => {
  GATES.forEach((op, seed) => {
    const state = randomState(seed + 100);
    const before = bits(state);
    for (const t of [0, -0.5]) expect(applyFractionalGate(state, op, t)).toBe(state);
    for (const t of [1, 1.5]) {
      expect(bits(applyFractionalGate(state, op, t)), label(op)).toEqual(bits(applyGate(state, op)));
    }
    applyFractionalGate(state, op, 0.3);
    expect(bits(state), label(op)).toEqual(before);
  });
});

test('both endpoints are approached continuously, global phase included', () => {
  GATES.forEach((op, seed) => {
    const state = randomState(seed + 200);
    const end = applyGate(state, op);
    // the generator norm is at most π for the fixed gates and |angle|/2 for rotations.
    const rate = Math.max(Math.PI, Math.abs(op.angle ?? 0) / 2);
    for (const gap of [1e-2, 1e-4, 1e-6, 1e-9]) {
      const bound = rate * gap + TOLERANCE;
      expect(distance(applyFractionalGate(state, op, 1 - gap), end), `${label(op)} end gap ${gap}`).toBeLessThan(bound);
      expect(distance(applyFractionalGate(state, op, gap), state), `${label(op)} start gap ${gap}`).toBeLessThan(bound);
    }
    expect(distance(applyFractionalGate(state, op, 1 - Number.EPSILON / 2), end), label(op)).toBeLessThan(TOLERANCE);
  });
});

test('half powers match hand-computed square roots', () => {
  const amplitudes = (op: GateOp, index: number) => {
    const { real, imag } = applyFractionalGate(basisState(index, 1), op, 0.5);
    return [real[0], imag[0], real[1], imag[1]];
  };
  const expectClose = (actual: number[], expected: number[]) =>
    actual.forEach((value, i) => expect(Math.abs(value - expected[i])).toBeLessThan(TOLERANCE));
  const r = Math.SQRT1_2;
  const eighth = Math.PI / 8;
  expectClose(amplitudes(gate('X'), 0), [0.5, 0.5, 0.5, -0.5]);
  expectClose(amplitudes(gate('Y'), 0), [0.5, 0.5, 0.5, 0.5]);
  expectClose(amplitudes(gate('Y'), 1), [-0.5, -0.5, 0.5, 0.5]);
  expectClose(amplitudes(gate('H'), 0), [(1 + r) / 2, (1 - r) / 2, r / 2, -r / 2]);
  expectClose(amplitudes(gate('Z'), 1), [0, 0, 0, 1]);
  expectClose(amplitudes(gate('S'), 1), [0, 0, r, r]);
  expectClose(amplitudes(gate('T'), 1), [0, 0, Math.cos(eighth), Math.sin(eighth)]);
  expectClose(amplitudes(gate('RX', 0, null, Math.PI), 0), [r, 0, 0, -r]);
});

type Vector = readonly [number, number, number];

// computed here from the amplitudes so this file does not depend on sim/bloch.
function bloch({ real, imag }: QuantumState): Vector {
  return [
    2 * (real[0] * real[1] + imag[0] * imag[1]),
    2 * (real[0] * imag[1] - imag[0] * real[1]),
    real[0] ** 2 + imag[0] ** 2 - real[1] ** 2 - imag[1] ** 2,
  ];
}

// right-handed rotation of v about the unit axis k (rodrigues).
function rotate(v: Vector, k: Vector, angle: number): Vector {
  const dot = v[0] * k[0] + v[1] * k[1] + v[2] * k[2];
  const cross: Vector = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const at = (i: 0 | 1 | 2) => v[i] * c + cross[i] * s + k[i] * dot * (1 - c);
  return [at(0), at(1), at(2)];
}

test('bloch paths are rotations about the gate axis at constant rate', () => {
  const r = Math.SQRT1_2;
  const cases: readonly (readonly [GateOp, Vector, number])[] = [
    [gate('X'), [1, 0, 0], Math.PI],
    [gate('Y'), [0, 1, 0], Math.PI],
    [gate('Z'), [0, 0, 1], Math.PI],
    [gate('H'), [r, 0, r], Math.PI],
    [gate('S'), [0, 0, 1], Math.PI / 2],
    [gate('T'), [0, 0, 1], Math.PI / 4],
    [gate('RX', 0, null, -2.3), [1, 0, 0], -2.3],
    [gate('RY', 0, null, 7.5), [0, 1, 0], 7.5],
    [gate('RZ', 0, null, 1.1), [0, 0, 1], 1.1],
  ];
  for (const [op, axis, angle] of cases) {
    for (const state of [basisState(0, 1), basisState(1, 1), randomState(31, 1), randomState(32, 1)]) {
      const start = bloch(state);
      for (let k = 0; k <= 40; k++) {
        const t = k / 40;
        const actual = bloch(applyFractionalGate(state, op, t));
        const expected = rotate(start, axis, angle * t);
        const error = worst(3, i => Math.abs(actual[i] - expected[i]));
        expect(error, `${label(op)} t=${t}`).toBeLessThan(TOLERANCE);
      }
    }
  }
});

test('controlled fractions leave control = 0 bitwise untouched and act as U^t on control = 1', () => {
  for (const op of GATES.filter(({ control }) => control !== null)) {
    const plain = gate(op.name === 'CX' ? 'X' : 'Z', op.target);
    for (const t of [0.1, 0.5, 0.9]) {
      const state = randomState(op.target * 10 + op.control! + 300);
      const actual = applyFractionalGate(state, op, t);
      const uncontrolled = applyFractionalGate(state, plain, t);
      for (let i = 0; i < state.real.length; i++) {
        if ((i >> op.control!) & 1) {
          expect(Math.abs(actual.real[i] - uncontrolled.real[i])).toBeLessThan(TOLERANCE);
          expect(Math.abs(actual.imag[i] - uncontrolled.imag[i])).toBeLessThan(TOLERANCE);
        } else {
          expect(Object.is(actual.real[i], state.real[i]), `${label(op)} index ${i}`).toBe(true);
          expect(Object.is(actual.imag[i], state.imag[i]), `${label(op)} index ${i}`).toBe(true);
        }
      }
    }
  }
});

test('invalid input is rejected', () => {
  expect(() => applyFractionalGate(zeroState(1), gate('X'), NaN)).toThrow(/fraction/);
  expect(() => applyFractionalGate(zeroState(1), gate('RX'), 0.5)).toThrow(/angle/);
});
