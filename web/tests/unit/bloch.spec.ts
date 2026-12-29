import { expect, test } from '@playwright/test';
import { blochLength, blochVector, blochVectors, purity } from '../../src/playground/sim/bloch';
import type { BlochVector, QuantumState } from '../../src/playground/types';

type Complex = readonly [number, number];
type Qubit = readonly [Complex, Complex];

const TOLERANCE = 1e-12;
const R = Math.SQRT1_2;

const CARDINALS: readonly { name: string; qubit: Qubit; vector: BlochVector }[] = [
  { name: '|0⟩', qubit: [[1, 0], [0, 0]], vector: { x: 0, y: 0, z: 1 } },
  { name: '|1⟩', qubit: [[0, 0], [1, 0]], vector: { x: 0, y: 0, z: -1 } },
  { name: '|+⟩', qubit: [[R, 0], [R, 0]], vector: { x: 1, y: 0, z: 0 } },
  { name: '|−⟩', qubit: [[R, 0], [-R, 0]], vector: { x: -1, y: 0, z: 0 } },
  { name: '|+i⟩', qubit: [[R, 0], [0, R]], vector: { x: 0, y: 1, z: 0 } },
  { name: '|−i⟩', qubit: [[R, 0], [0, -R]], vector: { x: 0, y: -1, z: 0 } },
];

const PAULIS: Record<'x' | 'y' | 'z', readonly (readonly Complex[])[]> = {
  x: [[[0, 0], [1, 0]], [[1, 0], [0, 0]]],
  y: [[[0, 0], [0, -1]], [[0, 1], [0, 0]]],
  z: [[[1, 0], [0, 0]], [[0, 0], [-1, 0]]],
};

const multiply = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];

function stateFrom(amplitudes: readonly Complex[]): QuantumState {
  return {
    numQubits: Math.log2(amplitudes.length),
    real: Float64Array.from(amplitudes, value => value[0]),
    imag: Float64Array.from(amplitudes, value => value[1]),
  };
}

// qubits[0] is q0, the least significant index bit.
function productState(qubits: readonly Qubit[]): QuantumState {
  return stateFrom(Array.from({ length: 2 ** qubits.length }, (_, index) =>
    qubits.reduce<Complex>((value, qubit, position) =>
      multiply(value, qubit[Math.floor(index / 2 ** position) % 2]), [1, 0])));
}

// ⟨ψ|P|ψ⟩ as a full double sum over the 2^n by 2^n operator I⊗…⊗P⊗…⊗I.
function expectation(state: QuantumState, qubit: number, pauli: readonly (readonly Complex[])[]): Complex {
  const size = state.real.length;
  let re = 0;
  let im = 0;
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      if (((row ^ column) & ~(1 << qubit)) !== 0) continue;
      const element = pauli[(row >> qubit) & 1][(column >> qubit) & 1];
      const ket = multiply(element, [state.real[column], state.imag[column]]);
      const term = multiply([state.real[row], -state.imag[row]], ket);
      re += term[0];
      im += term[1];
    }
  }
  return [re, im];
}

function seededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(value ^ (value >>> 15), value | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function randomState(numQubits: number, random: () => number): QuantumState {
  const raw = Array.from({ length: 2 ** numQubits }, (): Complex => {
    const radius = Math.sqrt(-2 * Math.log(1 - random()));
    const angle = 2 * Math.PI * random();
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });
  const norm = Math.sqrt(raw.reduce((sum, [re, im]) => sum + re * re + im * im, 0));
  return stateFrom(raw.map(([re, im]): Complex => [re / norm, im / norm]));
}

function expectVector(actual: BlochVector, expected: BlochVector, context: string) {
  for (const axis of ['x', 'y', 'z'] as const) {
    expect(Math.abs(actual[axis] - expected[axis]), `${context} ${axis}`).toBeLessThanOrEqual(TOLERANCE);
  }
}

test('cardinal states on every qubit of three-qubit product states', () => {
  // every combination, so each qubit is checked against every neighbour.
  for (const a of CARDINALS) for (const b of CARDINALS) for (const c of CARDINALS) {
    const qubits = [a, b, c];
    const vectors = blochVectors(productState(qubits.map(item => item.qubit)));
    expect(vectors).toHaveLength(3);
    vectors.forEach((vector, qubit) => {
      const context = `${qubits.map(item => item.name).join(' ')} q${qubit}`;
      expectVector(vector, qubits[qubit].vector, context);
      expect(Math.abs(blochLength(vector) - 1), context).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(purity(vector) - 1), context).toBeLessThanOrEqual(TOLERANCE);
    });
  }
});

test('every qubit of the four Bell states is maximally mixed', () => {
  const bells: Complex[][] = [
    [[R, 0], [0, 0], [0, 0], [R, 0]],
    [[R, 0], [0, 0], [0, 0], [-R, 0]],
    [[0, 0], [R, 0], [R, 0], [0, 0]],
    [[0, 0], [R, 0], [-R, 0], [0, 0]],
  ];
  bells.forEach((bell, index) => blochVectors(stateFrom(bell)).forEach((vector, qubit) => {
    expectVector(vector, { x: 0, y: 0, z: 0 }, `bell ${index} q${qubit}`);
    expect(Math.abs(purity(vector) - 0.5)).toBeLessThanOrEqual(TOLERANCE);
  }));
});

test('every qubit of GHZ states is maximally mixed', () => {
  for (let numQubits = 3; numQubits <= 6; numQubits += 1) {
    const last = 2 ** numQubits - 1;
    const ghz = stateFrom(Array.from({ length: last + 1 }, (_, index): Complex => [index === 0 || index === last ? R : 0, 0]));
    blochVectors(ghz).forEach((vector, qubit) =>
      expectVector(vector, { x: 0, y: 0, z: 0 }, `ghz ${numQubits} q${qubit}`));
  }
});

test('random states match independent Pauli expectation values', () => {
  const random = seededRandom(20260914);
  for (let numQubits = 1; numQubits <= 6; numQubits += 1) {
    for (let trial = 0; trial < 20; trial += 1) {
      const state = randomState(numQubits, random);
      blochVectors(state).forEach((vector, qubit) => {
        const context = `n=${numQubits} trial=${trial} q${qubit}`;
        const values = { x: 0, y: 0, z: 0 };
        for (const axis of ['x', 'y', 'z'] as const) {
          const [re, im] = expectation(state, qubit, PAULIS[axis]);
          expect(Math.abs(im), `${context} ${axis} is real`).toBeLessThanOrEqual(TOLERANCE);
          values[axis] = re;
        }
        expectVector(vector, values, context);
        expect(blochLength(vector), context).toBeLessThanOrEqual(1 + TOLERANCE);
        if (numQubits === 1) expect(Math.abs(blochLength(vector) - 1), context).toBeLessThanOrEqual(TOLERANCE);
      });
    }
  }
});

test('RY(θ)|0⟩ is (sin θ, 0, cos θ) on every qubit', () => {
  for (let numQubits = 1; numQubits <= 4; numQubits += 1) {
    for (let k = -32; k <= 32; k += 1) {
      const theta = (k * Math.PI) / 16;
      const rotated: Qubit = [[Math.cos(theta / 2), 0], [Math.sin(theta / 2), 0]];
      for (let qubit = 0; qubit < numQubits; qubit += 1) {
        const state = productState(Array.from({ length: numQubits }, (_, q) => (q === qubit ? rotated : CARDINALS[0].qubit)));
        blochVectors(state).forEach((vector, q) => expectVector(
          vector,
          q === qubit ? { x: Math.sin(theta), y: 0, z: Math.cos(theta) } : { x: 0, y: 0, z: 1 },
          `θ=${k}π/16 n=${numQubits} rotated q${qubit}, read q${q}`,
        ));
      }
    }
  }
});

test('a global phase leaves the vector unchanged', () => {
  const state = randomState(3, seededRandom(7));
  const phase: Complex = [Math.cos(1.1), Math.sin(1.1)];
  const turned = stateFrom(Array.from(state.real, (re, index) => multiply([re, state.imag[index]], phase)));
  blochVectors(turned).forEach((vector, qubit) => expectVector(vector, blochVector(state, qubit), `q${qubit}`));
});

test('the input is untouched and never renormalized', () => {
  const state = stateFrom([[2, 0], [0, 0]]);
  expect(blochVector(state, 0)).toEqual({ x: 0, y: 0, z: 4 });
  expect([...state.real, ...state.imag]).toEqual([2, 0, 0, 0]);
});

test('length and purity formulas', () => {
  expect(blochLength({ x: 0.36, y: 0.48, z: 0 })).toBeCloseTo(0.6, 14);
  expect(purity({ x: 0.36, y: 0.48, z: 0 })).toBeCloseTo(0.68, 14);
  expect(purity({ x: 0, y: 0, z: 0 })).toBe(0.5);
});

test('out of range qubits are rejected', () => {
  const state = stateFrom([[1, 0], [0, 0], [0, 0], [0, 0]]);
  for (const qubit of [-1, 2, 0.5, Number.NaN]) expect(() => blochVector(state, qubit)).toThrow(RangeError);
});
