import { expect, test } from '@playwright/test';
import type { Circuit, GateName, GateOp, QuantumState } from '../../src/playground/types';
import { ROTATION_GATES, SINGLE_GATES } from '../../src/playground/types';
import {
  applyGate, applyMatrix, fidelity, matrixOf, normSquared, probabilities, runCircuit, runPrefixes, zeroState,
} from '../../src/playground/sim/simulator';

const TOLERANCE = 1e-12;
type Complex = readonly [number, number];
type Dense = readonly (readonly Complex[])[];

const isRotation = (name: GateName) => (ROTATION_GATES as readonly string[]).includes(name);
const gate = (name: GateName, target: number, angle: number | null = null, control: number | null = null): GateOp =>
  ({ name, target, control, angle });
const controlled = (name: 'CX' | 'CZ', control: number, target: number) => gate(name, target, null, control);
const circuit = (numQubits: number, ...operations: GateOp[]): Circuit => ({ numQubits, operations });

function stateOf(amplitudes: readonly Complex[]): QuantumState {
  return {
    numQubits: Math.log2(amplitudes.length),
    real: Float64Array.from(amplitudes, value => value[0]),
    imag: Float64Array.from(amplitudes, value => value[1]),
  };
}

function maxError(actual: QuantumState, expected: QuantumState): number {
  // a size mismatch is an infinite error, never a partial comparison.
  if (actual.numQubits !== expected.numQubits) return Infinity;
  if (actual.real.length !== expected.real.length || actual.imag.length !== expected.imag.length) return Infinity;
  let worst = 0;
  for (let i = 0; i < expected.real.length; i += 1) {
    const errors = [Math.abs(actual.real[i] - expected.real[i]), Math.abs(actual.imag[i] - expected.imag[i])];
    // a nan must never pass the comparison.
    if (errors.some(Number.isNaN)) return Infinity;
    worst = Math.max(worst, ...errors);
  }
  return worst;
}

function expectState(actual: QuantumState, expected: QuantumState, context = ''): void {
  expect(maxError(actual, expected), context).toBeLessThanOrEqual(TOLERANCE);
}

// mulberry32: seeded so failures reproduce.
function randomSource(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function randomState(numQubits: number, seed: number): QuantumState {
  const random = randomSource(seed);
  const raw = Array.from({ length: 2 ** numQubits }, (): Complex => [random() * 2 - 1, random() * 2 - 1]);
  const norm = Math.sqrt(raw.reduce((sum, [re, im]) => sum + re * re + im * im, 0));
  return stateOf(raw.map(([re, im]): Complex => [re / norm, im / norm]));
}

// independent oracle: full operators from kronecker products, written without the simulator's matrices or pairs.
const add = (a: Complex, b: Complex): Complex => [a[0] + b[0], a[1] + b[1]];
const multiply = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const expi = (phase: number): Complex => [Math.cos(phase), Math.sin(phase)];
const O: Complex = [0, 0];
const ONE: Complex = [1, 0];
const IDENTITY: Dense = [[ONE, O], [O, ONE]];
const P0: Dense = [[ONE, O], [O, O]];
const P1: Dense = [[O, O], [O, ONE]];

function oracleMatrix(name: GateName, angle: number | null): Dense {
  const half = (angle ?? 0) / 2;
  const cos = Math.cos(half);
  const sin = Math.sin(half);
  const r = Math.SQRT1_2;
  switch (name) {
    case 'X': case 'CX': return [[O, ONE], [ONE, O]];
    case 'Y': return [[O, [0, -1]], [[0, 1], O]];
    case 'Z': case 'CZ': return [[ONE, O], [O, [-1, 0]]];
    case 'H': return [[[r, 0], [r, 0]], [[r, 0], [-r, 0]]];
    case 'S': return [[ONE, O], [O, [0, 1]]];
    case 'T': return [[ONE, O], [O, [r, r]]];
    case 'RX': return [[[cos, 0], [0, -sin]], [[0, -sin], [cos, 0]]];
    case 'RY': return [[[cos, 0], [-sin, 0]], [[sin, 0], [cos, 0]]];
    case 'RZ': return [[expi(-half), O], [O, expi(half)]];
  }
}

const kron = (a: Dense, b: Dense): Dense =>
  a.flatMap(rowA => b.map(rowB => rowA.flatMap(x => rowB.map(y => multiply(x, y)))));

// the leftmost factor is q[n-1], so q0 ends up least significant.
function embed(numQubits: number, factors: Readonly<Record<number, Dense>>): Dense {
  let result: Dense = [[ONE]];
  for (let qubit = numQubits - 1; qubit >= 0; qubit -= 1) result = kron(result, factors[qubit] ?? IDENTITY);
  return result;
}

function oracleOperator(numQubits: number, op: GateOp): Dense {
  const matrix = oracleMatrix(op.name, op.angle);
  if (op.control === null) return embed(numQubits, { [op.target]: matrix });
  const off = embed(numQubits, { [op.control]: P0 });
  const on = embed(numQubits, { [op.control]: P1, [op.target]: matrix });
  return off.map((row, r) => row.map((value, c) => add(value, on[r][c])));
}

function oracleApply(state: QuantumState, op: GateOp): QuantumState {
  return stateOf(oracleOperator(state.numQubits, op).map(row =>
    row.reduce((sum, value, i) => add(sum, multiply(value, [state.real[i], state.imag[i]])), O)));
}

const ANGLES = [0, 0.7, -1.3, Math.PI / 2, Math.PI, 2 * Math.PI, 3 * Math.PI, 11.9];

function singleGates(target: number): GateOp[] {
  return SINGLE_GATES.flatMap(name =>
    isRotation(name) ? ANGLES.map(angle => gate(name, target, angle)) : [gate(name, target)]);
}

test('zero state', () => {
  for (let n = 1; n <= 6; n += 1) {
    const state = zeroState(n);
    expect(state.numQubits).toBe(n);
    expect([...state.real]).toEqual([1, ...Array<number>(2 ** n - 1).fill(0)]);
    expect([...state.imag]).toEqual(Array<number>(2 ** n).fill(0));
  }
});

test('every gate gives its analytic column on both basis states, phases included', () => {
  const r = Math.SQRT1_2;
  const theta = 0.7;
  const c = Math.cos(theta / 2);
  const s = Math.sin(theta / 2);
  const cases: readonly [GateName, number | null, readonly Complex[], readonly Complex[]][] = [
    ['X', null, [O, ONE], [ONE, O]],
    ['Y', null, [O, [0, 1]], [[0, -1], O]],
    ['Z', null, [ONE, O], [O, [-1, 0]]],
    ['H', null, [[r, 0], [r, 0]], [[r, 0], [-r, 0]]],
    ['S', null, [ONE, O], [O, [0, 1]]],
    ['T', null, [ONE, O], [O, [r, r]]],
    ['RX', theta, [[c, 0], [0, -s]], [[0, -s], [c, 0]]],
    ['RY', theta, [[c, 0], [s, 0]], [[-s, 0], [c, 0]]],
    ['RZ', theta, [[c, -s], O], [O, [c, s]]],
  ];
  expect(cases.map(entry => entry[0])).toEqual([...SINGLE_GATES]);
  for (const [name, angle, onZero, onOne] of cases) {
    expectState(applyGate(stateOf([ONE, O]), gate(name, 0, angle)), stateOf(onZero), `${name}|0>`);
    expectState(applyGate(stateOf([O, ONE]), gate(name, 0, angle)), stateOf(onOne), `${name}|1>`);
  }
});

test('controlled gates act on basis states by bit value', () => {
  // collected so thousands of cases need only one assertion.
  const failures: string[] = [];
  let checked = 0;
  for (let n = 2; n <= 6; n += 1) {
    for (let control = 0; control < n; control += 1) {
      for (let target = 0; target < n; target += 1) {
        if (control === target) continue;
        for (let basis = 0; basis < 2 ** n; basis += 1) {
          const basisState = (label: string, sign = 1) =>
            stateOf(Array.from({ length: 2 ** n }, (_, i): Complex =>
              i.toString(2).padStart(n, '0') === label ? [sign, 0] : O));
          // labels read q[n-1]…q0, so q0 is the last character.
          const bits = [...basis.toString(2).padStart(n, '0')];
          const active = bits[n - 1 - control] === '1';
          const flipped = bits.map((bit, i) => (active && i === n - 1 - target ? (bit === '1' ? '0' : '1') : bit));
          const sign = active && bits[n - 1 - target] === '1' ? -1 : 1;
          const input = basisState(bits.join(''));
          const context = `n=${n} control=${control} target=${target} basis=${bits.join('')}`;
          if (maxError(applyGate(input, controlled('CX', control, target)), basisState(flipped.join(''))) !== 0) failures.push(`CX ${context}`);
          if (maxError(applyGate(input, controlled('CZ', control, target)), basisState(bits.join(''), sign)) !== 0) failures.push(`CZ ${context}`);
          checked += 1;
        }
      }
    }
  }
  expect(failures).toEqual([]);
  // sum of n(n-1)2^n for n = 2..6.
  expect(checked).toBe(2 * 4 + 6 * 8 + 12 * 16 + 20 * 32 + 30 * 64);
});

for (let n = 1; n <= 6; n += 1) {
  test(`${n} qubit gates match the dense oracle on every target and control`, () => {
    const input = randomState(n, 1000 + n);
    for (let target = 0; target < n; target += 1) {
      const operations = singleGates(target);
      for (let control = 0; control < n; control += 1) {
        if (control !== target) operations.push(controlled('CX', control, target), controlled('CZ', control, target));
      }
      for (const op of operations) {
        const output = applyGate(input, op);
        expectState(output, oracleApply(input, op), JSON.stringify(op));
        expect(Math.abs(normSquared(output) - 1), JSON.stringify(op)).toBeLessThanOrEqual(TOLERANCE);
      }
    }
  });
}

test('controlled 2x2 matrices match the dense oracle', () => {
  for (let n = 2; n <= 4; n += 1) {
    const input = randomState(n, 2000 + n);
    for (let target = 0; target < n; target += 1) {
      for (let control = 0; control < n; control += 1) {
        if (control === target) continue;
        for (const op of singleGates(target)) {
          // the oracle reads the control from the operation; the public gate set has no controlled Y, H, ...
          expectState(applyMatrix(input, matrixOf(op), target, control), oracleApply(input, { ...op, control }));
        }
      }
    }
    expectState(applyMatrix(input, matrixOf(gate('X', 0)), 0, 1), applyGate(input, controlled('CX', 1, 0)));
    expectState(applyMatrix(input, matrixOf(gate('Z', 0)), 0, 1), applyGate(input, controlled('CZ', 1, 0)));
  }
});

test('random circuits match the dense oracle step by step', () => {
  for (let n = 1; n <= 5; n += 1) {
    const random = randomSource(3000 + n);
    const pick = (limit: number) => Math.floor(random() * limit);
    const operations = Array.from({ length: 40 }, (): GateOp => {
      const target = pick(n);
      if (n > 1 && random() < 0.4) {
        return controlled(random() < 0.5 ? 'CX' : 'CZ', (target + 1 + pick(n - 1)) % n, target);
      }
      const name = SINGLE_GATES[pick(SINGLE_GATES.length)];
      return gate(name, target, isRotation(name) ? (random() - 0.5) * 20 : null);
    });
    const prefixes = runPrefixes(circuit(n, ...operations));
    expect(prefixes).toHaveLength(operations.length + 1);
    let expected = zeroState(n);
    expectState(prefixes[0], expected);
    operations.forEach((op, i) => {
      expected = oracleApply(expected, op);
      expectState(prefixes[i + 1], expected, `n=${n} step=${i + 1}`);
      // the same arithmetic must give the same bits, not merely close values.
      expect(maxError(runCircuit(circuit(n, ...operations.slice(0, i + 1))), prefixes[i + 1])).toBe(0);
      expect(Math.abs(normSquared(prefixes[i + 1]) - 1)).toBeLessThanOrEqual(TOLERANCE);
    });
    const start = randomState(n, 3100 + n);
    expectState(runCircuit(circuit(n, ...operations), start), operations.reduce(oracleApply, start), `n=${n} custom start`);
  }
});

test('inverse pairs restore the input', () => {
  const input = randomState(4, 4000);
  for (let q = 0; q < 4; q += 1) {
    const other = (q + 1) % 4;
    const repeat = (op: GateOp, count: number) => Array<GateOp>(count).fill(op);
    const sequences: GateOp[][] = [
      ...(['X', 'Y', 'Z', 'H'] as const).map(name => repeat(gate(name, q), 2)),
      repeat(gate('S', q), 4),
      repeat(gate('T', q), 8),
      ...ROTATION_GATES.map(name => [gate(name, q, 1.234), gate(name, q, -1.234)]),
      repeat(controlled('CX', other, q), 2),
      repeat(controlled('CZ', other, q), 2),
    ];
    for (const operations of sequences) {
      expectState(runCircuit(circuit(4, ...operations), input), input, JSON.stringify(operations));
    }
  }
});

test('gate identities keep the relative and global phase', () => {
  const input = randomState(3, 5000);
  const run = (...operations: GateOp[]) => runCircuit(circuit(3, ...operations), input);
  expectState(run(gate('T', 1), gate('T', 1)), run(gate('S', 1)));
  expectState(run(gate('S', 1), gate('S', 1)), run(gate('Z', 1)));
  expectState(run(gate('H', 1), gate('X', 1), gate('H', 1)), run(gate('Z', 1)));
  expectState(run(gate('H', 0), controlled('CX', 2, 0), gate('H', 0)), run(controlled('CZ', 2, 0)));
  expectState(run(controlled('CZ', 2, 0)), run(controlled('CZ', 0, 2)));
  for (const name of ROTATION_GATES) {
    const turned = run(gate(name, 1, 2 * Math.PI));
    expectState(turned, stateOf(Array.from(input.real, (re, i): Complex => [-re, -input.imag[i]])), name);
  }
});

test('inputs are never modified or aliased', () => {
  const input = randomState(3, 6000);
  const real = [...input.real];
  const imag = [...input.imag];
  const all = circuit(3, ...singleGates(1), controlled('CX', 0, 2), controlled('CZ', 2, 1));
  const outputs = all.operations.map(op => applyGate(input, op));
  outputs.push(applyMatrix(input, matrixOf(gate('X', 0)), 0, 2), runCircuit(all, input), runCircuit(circuit(3), input));
  for (const output of outputs) {
    expect(output.real).not.toBe(input.real);
    expect(output.imag).not.toBe(input.imag);
    output.real.fill(9);
    output.imag.fill(9);
  }
  expect([...input.real]).toEqual(real);
  expect([...input.imag]).toEqual(imag);

  const prefixes = runPrefixes(circuit(1, gate('Z', 0), gate('Z', 0)));
  expect(new Set(prefixes.flatMap(state => [state.real, state.imag])).size).toBe(6);
});

test('bell and ghz states', () => {
  const r = Math.SQRT1_2;
  const bell = runCircuit(circuit(2, gate('H', 0), controlled('CX', 0, 1)));
  expectState(bell, stateOf([[r, 0], O, O, [r, 0]]));
  // the intermediate state is (|00> + |01>)/√2 because q0 is least significant.
  expectState(runPrefixes(circuit(2, gate('H', 0)))[1], stateOf([[r, 0], [r, 0], O, O]));
  for (let n = 2; n <= 6; n += 1) {
    const chain = Array.from({ length: n - 1 }, (_, q) => controlled('CX', q, q + 1));
    const ghz = runCircuit(circuit(n, gate('H', 0), ...chain));
    expectState(ghz, stateOf(Array.from({ length: 2 ** n }, (_, i): Complex => (i === 0 || i === 2 ** n - 1 ? [r, 0] : O))));
    const p = probabilities(ghz);
    expect(p).toBeInstanceOf(Float64Array);
    expect(p[0]).toBeCloseTo(0.5, 12);
    expect(p[p.length - 1]).toBeCloseTo(0.5, 12);
  }
});

test('zeros are positive, so a negative real amplitude has phase π', () => {
  const minus = runCircuit(circuit(1, gate('X', 0), gate('Z', 0)));
  expect(Math.atan2(minus.imag[1], minus.real[1])).toBe(Math.PI);
  const both = runCircuit(circuit(2, gate('X', 0), gate('X', 1), controlled('CZ', 0, 1)));
  expect(Math.atan2(both.imag[3], both.real[3])).toBe(Math.PI);
  // cz on |00> negates an amplitude that is exactly zero.
  const untouched = applyGate(zeroState(2), controlled('CZ', 0, 1));
  for (const state of [minus, both, untouched]) {
    expect([...state.real, ...state.imag].some(value => Object.is(value, -0))).toBe(false);
  }
});

test('norm and probabilities report the state without renormalizing it', () => {
  const state = stateOf([[3, 0], [0, 4]]);
  expect([...probabilities(state)]).toEqual([9, 16]);
  expect(normSquared(state)).toBe(25);
  expect(normSquared(applyGate(state, gate('X', 0)))).toBe(25);
});

test('fidelity ignores global phase but not relative phase', () => {
  const a = randomState(3, 7000);
  const phase = expi(1.1);
  const rotated = stateOf(Array.from(a.real, (re, i) => multiply(phase, [re, a.imag[i]])));
  expect(fidelity(a, a)).toBeCloseTo(1, 12);
  expect(fidelity(a, rotated)).toBeCloseTo(1, 12);
  const r = Math.SQRT1_2;
  const plus = stateOf([[r, 0], [r, 0]]);
  expect(fidelity(plus, stateOf([[r, 0], [-r, 0]]))).toBeCloseTo(0, 12);
  expect(fidelity(plus, stateOf([[r, 0], [0, r]]))).toBeCloseTo(0.5, 12);
  const b = randomState(3, 7001);
  expect(fidelity(a, b)).toBeCloseTo(fidelity(b, a), 12);
  expect(fidelity(a, b)).toBeLessThan(1);
});

test('invalid input is rejected', () => {
  const state = zeroState(2);
  for (const n of [0, -1, 1.5, NaN, Infinity, 31]) expect(() => zeroState(n)).toThrow(/number of qubits/);
  for (const target of [-1, 2, 0.5, NaN]) {
    expect(() => applyGate(state, gate('X', target))).toThrow(/target qubit/);
    expect(() => applyMatrix(state, matrixOf(gate('X', 0)), target, null)).toThrow(/target qubit/);
    expect(() => applyGate(state, controlled('CX', target, 0))).toThrow(/control qubit/);
    expect(() => applyGate(state, controlled('CZ', 0, target))).toThrow(/target qubit/);
  }
  expect(() => applyGate(state, controlled('CX', 1, 1))).toThrow(/distinct/);
  expect(() => applyMatrix(state, matrixOf(gate('X', 0)), 1, 1)).toThrow(/distinct/);
  expect(() => applyGate(state, gate('CX', 0))).toThrow(/requires a control/);
  expect(() => applyGate(state, gate('H', 0, null, 1))).toThrow(/does not accept a control/);
  for (const angle of [null, NaN, Infinity]) {
    for (const name of ROTATION_GATES) expect(() => applyGate(state, gate(name, 0, angle))).toThrow(/finite angle/);
  }
  expect(() => matrixOf(controlled('CX', 0, 1))).toThrow(/not a single-qubit gate/);
  expect(() => matrixOf(controlled('CZ', 0, 1))).toThrow(/not a single-qubit gate/);
  expect(() => matrixOf({ ...gate('X', 0), name: 'CCX' as GateName })).toThrow(/unsupported gate/);
  expect(() => applyMatrix(state, [1, 0, 0, 0, 0, 0, NaN, 0], 0, null)).toThrow(/8 finite numbers/);

  const short: QuantumState = { ...state, imag: new Float64Array(3) };
  for (const use of [
    () => applyGate(short, gate('X', 0)),
    () => applyGate(short, controlled('CX', 0, 1)),
    () => runCircuit(circuit(2), short),
    () => probabilities(short),
    () => normSquared(short),
    () => fidelity(state, short),
  ]) expect(use).toThrow(/needs 4 real and imaginary/);
  expect(() => runCircuit(circuit(3), state)).toThrow(/does not match/);
  expect(() => fidelity(state, zeroState(3))).toThrow(/same number of qubits/);
});
