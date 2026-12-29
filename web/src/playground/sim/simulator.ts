import type { Circuit, GateOp, QuantumState } from '../types';

// row-major [re00, im00, re01, im01, re10, im10, re11, im11].
export type Matrix2 = readonly [number, number, number, number, number, number, number, number];

// basis indices use signed 32-bit operators.
const INDEX_LIMIT = 30;

function checkNumQubits(numQubits: number): void {
  if (!Number.isInteger(numQubits) || numQubits < 1 || numQubits > INDEX_LIMIT) {
    throw new RangeError(`number of qubits must be an integer from 1 to ${INDEX_LIMIT}`);
  }
}

function checkState(state: QuantumState): void {
  checkNumQubits(state.numQubits);
  const size = 1 << state.numQubits;
  if (state.real.length !== size || state.imag.length !== size) {
    throw new RangeError(`a ${state.numQubits}-qubit state needs ${size} real and imaginary amplitudes`);
  }
}

function checkQubit(qubit: number, numQubits: number, role: 'target' | 'control'): void {
  if (!Number.isInteger(qubit)) throw new TypeError(`${role} qubit must be an integer`);
  if (qubit < 0 || qubit >= numQubits) throw new RangeError(`${role} qubit is outside the circuit`);
}

function checkOperands(state: QuantumState, target: number, control: number | null): void {
  checkState(state);
  checkQubit(target, state.numQubits, 'target');
  if (control === null) return;
  checkQubit(control, state.numQubits, 'control');
  if (control === target) throw new RangeError('control and target must be distinct');
}

function copyState(state: QuantumState): QuantumState {
  return { numQubits: state.numQubits, real: state.real.slice(), imag: state.imag.slice() };
}

// visits each pair differing only in the target bit, once, where the control bit is 1.
function forEachPair(
  numQubits: number,
  target: number,
  control: number | null,
  visit: (low: number, high: number) => void,
): void {
  const size = 1 << numQubits;
  const stride = 1 << target;
  const controlMask = control === null ? 0 : 1 << control;
  for (let block = 0; block < size; block += 2 * stride) {
    for (let low = block; low < block + stride; low += 1) {
      if ((low & controlMask) === controlMask) visit(low, low + stride);
    }
  }
}

export function zeroState(numQubits: number): QuantumState {
  checkNumQubits(numQubits);
  const real = new Float64Array(1 << numQubits);
  real[0] = 1;
  return { numQubits, real, imag: new Float64Array(1 << numQubits) };
}

function halfAngle(op: GateOp): number {
  if (typeof op.angle !== 'number' || !Number.isFinite(op.angle)) {
    throw new TypeError(`${op.name} requires a finite angle`);
  }
  return op.angle / 2;
}

export function matrixOf(op: GateOp): Matrix2 {
  switch (op.name) {
    case 'X':
      return [0, 0, 1, 0, 1, 0, 0, 0];
    case 'Y':
      return [0, 0, 0, -1, 0, 1, 0, 0];
    case 'Z':
      return [1, 0, 0, 0, 0, 0, -1, 0];
    case 'H': {
      const h = 1 / Math.sqrt(2);
      return [h, 0, h, 0, h, 0, -h, 0];
    }
    case 'S':
      return [1, 0, 0, 0, 0, 0, 0, 1];
    case 'T':
      return [1, 0, 0, 0, 0, 0, Math.cos(Math.PI / 4), Math.sin(Math.PI / 4)];
    case 'RX': {
      const half = halfAngle(op);
      const c = Math.cos(half);
      const s = Math.sin(half);
      return [c, 0, 0, -s, 0, -s, c, 0];
    }
    case 'RY': {
      const half = halfAngle(op);
      const c = Math.cos(half);
      const s = Math.sin(half);
      return [c, 0, -s, 0, s, 0, c, 0];
    }
    case 'RZ': {
      const half = halfAngle(op);
      const c = Math.cos(half);
      const s = Math.sin(half);
      return [c, -s, 0, 0, 0, 0, c, s];
    }
    case 'CX':
    case 'CZ':
      throw new Error(`${op.name} is not a single-qubit gate`);
    default:
      throw new Error(`unsupported gate: ${String(op.name)}`);
  }
}

export function applyMatrix(
  state: QuantumState,
  matrix: Matrix2,
  target: number,
  control: number | null,
): QuantumState {
  checkOperands(state, target, control);
  if (matrix.length !== 8 || !matrix.every(Number.isFinite)) {
    throw new TypeError('matrix must hold 8 finite numbers');
  }
  const [re00, im00, re01, im01, re10, im10, re11, im11] = matrix;
  const next = copyState(state);
  const { real, imag } = next;
  forEachPair(state.numQubits, target, control, (low, high) => {
    const lowRe = real[low];
    const lowIm = imag[low];
    const highRe = real[high];
    const highIm = imag[high];
    // adding 0 turns -0 into 0, so atan2 gives π rather than -π for negative real amplitudes.
    real[low] = re00 * lowRe - im00 * lowIm + (re01 * highRe - im01 * highIm) + 0;
    imag[low] = re00 * lowIm + im00 * lowRe + (re01 * highIm + im01 * highRe) + 0;
    real[high] = re10 * lowRe - im10 * lowIm + (re11 * highRe - im11 * highIm) + 0;
    imag[high] = re10 * lowIm + im10 * lowRe + (re11 * highIm + im11 * highRe) + 0;
  });
  return next;
}

export function applyGate(state: QuantumState, op: GateOp): QuantumState {
  if (op.name !== 'CX' && op.name !== 'CZ') {
    if (op.control !== null) throw new Error(`${op.name} does not accept a control qubit`);
    return applyMatrix(state, matrixOf(op), op.target, null);
  }
  if (op.control === null) throw new Error(`${op.name} requires a control qubit`);
  checkOperands(state, op.target, op.control);
  const next = copyState(state);
  const { real, imag } = next;
  if (op.name === 'CX') {
    forEachPair(state.numQubits, op.target, op.control, (low, high) => {
      real[low] = state.real[high];
      imag[low] = state.imag[high];
      real[high] = state.real[low];
      imag[high] = state.imag[low];
    });
  } else {
    forEachPair(state.numQubits, op.target, op.control, (_low, high) => {
      // subtracting from 0 negates without producing -0.
      real[high] = 0 - real[high];
      imag[high] = 0 - imag[high];
    });
  }
  return next;
}

export function runCircuit(circuit: Circuit, initial?: QuantumState): QuantumState {
  checkNumQubits(circuit.numQubits);
  if (initial !== undefined) {
    checkState(initial);
    if (initial.numQubits !== circuit.numQubits) {
      throw new RangeError('initial state size does not match the circuit');
    }
  }
  const start = initial === undefined ? zeroState(circuit.numQubits) : copyState(initial);
  return circuit.operations.reduce(applyGate, start);
}

export function runPrefixes(circuit: Circuit): QuantumState[] {
  const states = [zeroState(circuit.numQubits)];
  for (const op of circuit.operations) states.push(applyGate(states[states.length - 1], op));
  return states;
}

export function probabilities(state: QuantumState): Float64Array {
  checkState(state);
  return state.real.map((re, index) => re * re + state.imag[index] * state.imag[index]);
}

export function normSquared(state: QuantumState): number {
  return probabilities(state).reduce((sum, value) => sum + value, 0);
}

// |<a|b>|^2; global phase has no effect. inputs are not renormalized.
export function fidelity(a: QuantumState, b: QuantumState): number {
  checkState(a);
  checkState(b);
  if (a.numQubits !== b.numQubits) throw new RangeError('states must have the same number of qubits');
  let re = 0;
  let im = 0;
  for (let i = 0; i < a.real.length; i += 1) {
    re += a.real[i] * b.real[i] + a.imag[i] * b.imag[i];
    im += a.real[i] * b.imag[i] - a.imag[i] * b.real[i];
  }
  return re * re + im * im;
}
