// pure circuit editing and validation; every function returns a new value or the unchanged input.
import {
  CONTROLLED_GATES,
  MAX_OPERATIONS,
  MAX_QUBITS,
  ROTATION_GATES,
  SINGLE_GATES,
} from '../types';
import type { Circuit, ControlledGateName, GateName, GateOp, RotationGateName } from '../types';

const GATE_NAMES: readonly string[] = [...SINGLE_GATES, ...CONTROLLED_GATES];

export function isRotation(name: GateName): name is RotationGateName {
  return (ROTATION_GATES as readonly string[]).includes(name);
}

export function isControlled(name: GateName): name is ControlledGateName {
  return (CONTROLLED_GATES as readonly string[]).includes(name);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function integer(value: unknown, name: string, minimum: number, maximum = Infinity): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`${name} must be an integer`);
  }
  if (value < minimum) throw new Error(`${name} must be at least ${minimum}`);
  if (value > maximum) throw new Error(`${name} must be at most ${maximum}`);
  // turns -0 into 0
  return value + 0;
}

function qubitCount(value: unknown): number {
  return integer(value, 'number of qubits', 1, MAX_QUBITS);
}

function gateName(value: unknown): GateName {
  if (typeof value !== 'string') throw new Error('gate name must be a string');
  // the python gate accepts the same alias
  const name = value === 'CNOT' ? 'CX' : value;
  if (!GATE_NAMES.includes(name)) throw new Error(`unsupported gate: ${JSON.stringify(value)}`);
  return name as GateName;
}

export function validateGate(op: unknown, numQubits: number): GateOp {
  if (!isRecord(op)) throw new Error('operation must be a gate');
  integer(numQubits, 'number of qubits', 1);
  const name = gateName(op.name);
  const target = integer(op.target, 'target', 0);
  // omitted fields mean null, as with the python defaults
  const rawControl = op.control ?? null;
  const rawAngle = op.angle ?? null;
  let control: number | null = null;
  let angle: number | null = null;

  if (isControlled(name)) {
    if (rawControl === null) throw new Error(`${name} requires a control qubit`);
    control = integer(rawControl, 'control', 0);
    if (control === target) throw new Error('control and target must be distinct');
  } else if (rawControl !== null) {
    throw new Error(`${name} does not accept a control qubit`);
  }

  if (isRotation(name)) {
    if (rawAngle === null) throw new Error(`${name} requires an angle`);
    if (typeof rawAngle !== 'number') throw new Error('angle must be a real number');
    if (!Number.isFinite(rawAngle)) throw new Error('angle must be finite');
    angle = rawAngle;
  } else if (rawAngle !== null) {
    throw new Error(`${name} does not accept an angle`);
  }

  if (target >= numQubits) throw new Error('target qubit is outside the circuit');
  if (control !== null && control >= numQubits) {
    throw new Error('control qubit is outside the circuit');
  }
  return { name, target, control, angle };
}

export function validateCircuit(value: unknown): Circuit {
  if (!isRecord(value)) throw new Error('circuit must be an object');
  const numQubits = qubitCount(value.numQubits);
  if (!Array.isArray(value.operations)) throw new Error('operations must be a list');
  checkCapacity(value.operations.length);
  // Array.from also visits holes, which map would skip
  const operations = Array.from(value.operations as readonly unknown[], (op, index) => {
    try {
      return validateGate(op, numQubits);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`operation ${index + 1}: ${reason}`);
    }
  });
  return { numQubits, operations };
}

function checkCapacity(count: number): void {
  if (count > MAX_OPERATIONS) {
    throw new Error(`a circuit can hold at most ${MAX_OPERATIONS} operations`);
  }
}

export function createGate(name: GateName, target: number, numQubits: number): GateOp {
  let control: number | null = null;
  if (isControlled(name)) {
    if (numQubits < 2) throw new Error(`${name} needs a second qubit`);
    // on a tie the wire above wins
    control = target > 0 ? target - 1 : target + 1;
  }
  return validateGate(
    { name, target, control, angle: isRotation(name) ? Math.PI / 2 : null },
    numQubits,
  );
}

function operationIndex(circuit: Circuit, index: number): number {
  if (!Number.isInteger(index) || index < 0 || index >= circuit.operations.length) {
    throw new Error('operation index is outside the circuit');
  }
  return index;
}

function gapIndex(circuit: Circuit, index: number): number {
  if (!Number.isInteger(index) || index < 0 || index > circuit.operations.length) {
    throw new Error('insertion position is outside the circuit');
  }
  return index;
}

function splice(
  operations: readonly GateOp[],
  index: number,
  remove: number,
  ...added: readonly GateOp[]
): readonly GateOp[] {
  return [...operations.slice(0, index), ...added, ...operations.slice(index + remove)];
}

export function insertGate(circuit: Circuit, index: number, op: GateOp): Circuit {
  gapIndex(circuit, index);
  checkCapacity(circuit.operations.length + 1);
  const gate = validateGate(op, circuit.numQubits);
  return { ...circuit, operations: splice(circuit.operations, index, 0, gate) };
}

export function removeGate(circuit: Circuit, index: number): Circuit {
  operationIndex(circuit, index);
  return { ...circuit, operations: splice(circuit.operations, index, 1) };
}

export function replaceGate(circuit: Circuit, index: number, op: GateOp): Circuit {
  operationIndex(circuit, index);
  const gate = validateGate(op, circuit.numQubits);
  if (gatesEqual(circuit.operations[index], gate)) return circuit;
  return { ...circuit, operations: splice(circuit.operations, index, 1, gate) };
}

// `to` counts gaps before the gate is lifted out, so `from` and `from + 1` both leave it in place.
export function moveGate(circuit: Circuit, from: number, to: number, op?: GateOp): Circuit {
  operationIndex(circuit, from);
  gapIndex(circuit, to);
  const gate = op === undefined ? circuit.operations[from] : validateGate(op, circuit.numQubits);
  const destination = to > from ? to - 1 : to;
  if (destination === from) return replaceGate(circuit, from, gate);
  const operations = splice(splice(circuit.operations, from, 1), destination, 0, gate);
  return { ...circuit, operations };
}

function fits(op: GateOp, numQubits: number): boolean {
  return op.target < numQubits && (op.control === null || op.control < numQubits);
}

export function setNumQubits(circuit: Circuit, n: number): Circuit {
  const numQubits = qubitCount(n);
  if (numQubits === circuit.numQubits) return circuit;
  return { numQubits, operations: circuit.operations.filter((op) => fits(op, numQubits)) };
}

export function affectedByResize(circuit: Circuit, n: number): number {
  const numQubits = qubitCount(n);
  return circuit.operations.filter((op) => !fits(op, numQubits)).length;
}

export function gatesEqual(a: GateOp, b: GateOp): boolean {
  return (
    a.name === b.name && a.target === b.target && a.control === b.control && a.angle === b.angle
  );
}

export function circuitsEqual(a: Circuit, b: Circuit): boolean {
  if (a === b) return true;
  return (
    a.numQubits === b.numQubits &&
    a.operations.length === b.operations.length &&
    a.operations.every((op, index) => gatesEqual(op, b.operations[index]))
  );
}

export function gateLabel(op: GateOp): string {
  if (op.name === 'CX') return `CX q${op.control} → q${op.target}`;
  if (op.name === 'CZ') return `CZ q${op.control}, q${op.target}`;
  const angle = op.angle === null ? '' : `(${formatAngle(op.angle)})`;
  return `${op.name}${angle} on q${op.target}`;
}

const DENOMINATORS = [1, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32];
const MAX_NUMERATOR = 128;
// absorbs rounding in sums of angles while staying far below the printed precision
const FRACTION_TOLERANCE = 1e-12;

// four decimals stop being useful, and stop fitting, for magnitudes from here up.
const COMPACT_FROM = 1e7;

// e.g. "1.2346e20", which `parseAngle` also reads.
function compact(magnitude: number): string {
  const [digits, exponent] = magnitude.toExponential(4).split('e+');
  return `${Number(digits)}e${exponent}`;
}

export function formatAngle(radians: number): string {
  if (!Number.isFinite(radians)) return String(radians);
  if (Math.abs(radians) <= FRACTION_TOLERANCE) return '0';
  const magnitude = Math.abs(radians);
  const sign = radians < 0 ? '−' : '';
  for (const denominator of DENOMINATORS) {
    const numerator = Math.round((magnitude * denominator) / Math.PI);
    if (numerator < 1 || numerator > MAX_NUMERATOR) continue;
    if (Math.abs((numerator * Math.PI) / denominator - magnitude) > FRACTION_TOLERANCE) continue;
    const top = numerator === 1 ? 'π' : `${numerator}π`;
    return `${sign}${top}${denominator === 1 ? '' : `/${denominator}`}`;
  }
  return decimalAngle(radians);
}

// always a plain number, never a fraction of π.
export function decimalAngle(radians: number): string {
  const magnitude = Math.abs(radians);
  const digits = magnitude < COMPACT_FROM ? magnitude.toFixed(4) : compact(magnitude);
  return radians < 0 && Number(digits) !== 0 ? `−${digits}` : digits;
}

// null when the angle in degrees is too large for a double.
export function formatDegrees(radians: number): string | null {
  const magnitude = (Math.abs(radians) / Math.PI) * 180;
  if (!Number.isFinite(magnitude)) return null;
  const digits = magnitude < COMPACT_FROM ? String(Number(magnitude.toFixed(1))) : compact(magnitude);
  return `${radians < 0 && digits !== '0' ? '−' : ''}${digits}°`;
}

const NUMBER = String.raw`(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?`;
const ANGLE = new RegExp(
  String.raw`^([+-])?\s*(?:(${NUMBER})(?:\s*\*?\s*(pi))?|(pi))(?:\s*/\s*(${NUMBER}))?$`,
);
const MAX_ANGLE_TEXT = 64;

export function parseAngle(text: string): number | null {
  if (text.length > MAX_ANGLE_TEXT) return null;
  const normalized = text.trim().toLowerCase().replaceAll('π', 'pi').replaceAll('−', '-');
  const match = ANGLE.exec(normalized);
  if (!match) return null;
  const [, sign, coefficient, scaledPi, barePi, divisor] = match;
  const usesPi = scaledPi !== undefined || barePi !== undefined;
  const top = (coefficient === undefined ? 1 : Number(coefficient)) * (usesPi ? Math.PI : 1);
  const magnitude = top / (divisor === undefined ? 1 : Number(divisor));
  if (!Number.isFinite(magnitude)) return null;
  return sign === '-' && magnitude !== 0 ? -magnitude : magnitude;
}
