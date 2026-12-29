// circuit links. v1 text is `version.qubits.ops`, ops joined by `_`:
//   H0          single gate on a target
//   RZ2~1.5     rotation on a target, then the angle in radians
//   CX0-1       control, then target
// every character is unreserved in urls. v1 is frozen: a new format needs a new version number.

import { MAX_OPERATIONS, MAX_QUBITS } from '../types';
import type { Circuit, GateOp } from '../types';
import { validateCircuit } from './circuit';

const VERSION = '1';

// 25 characters: sign, `0.`, five zeros and 17 digits, as in -0.0000012345678901234567.
const LONGEST_ANGLE = 25;
const QUBIT_DIGITS = String(MAX_QUBITS - 1).length;
const LONGEST_OP = 'RX'.length + QUBIT_DIGITS + '~'.length + LONGEST_ANGLE;
const PREFIX = VERSION.length + 1 + String(MAX_QUBITS).length + 1;

// longest text the encoder can produce: 4 + 128 * 29 + 127 separators = 3843.
export const MAX_ENCODED_LENGTH = PREFIX + MAX_OPERATIONS * LONGEST_OP + (MAX_OPERATIONS - 1);

// no nested or adjacent overlapping quantifiers, so matching is linear.
const QUBIT = '(0|[1-9]\\d?)';
const ANGLE = '(-?(?:0|[1-9]\\d*)(?:\\.\\d+)?(?:e-?\\d+)?)';
const SINGLE = new RegExp(`^([XYZHST])${QUBIT}$`);
const ROTATION = new RegExp(`^(R[XYZ])${QUBIT}~${ANGLE}$`);
const CONTROLLED = new RegExp(`^(C[XZ])${QUBIT}-${QUBIT}$`);
const QUBIT_COUNT = /^[1-9]\d?$/;
const STEP = /^-?\d+$/;

function encodeAngle(angle: number): string {
  // String(-0) drops the sign, and `+` in a query string reads back as a space.
  return Object.is(angle, -0) ? '-0' : String(angle).replace('e+', 'e');
}

function encodeOp({ name, target, control, angle }: GateOp): string {
  if (control !== null) return `${name}${control}-${target}`;
  if (angle !== null) return `${name}${target}~${encodeAngle(angle)}`;
  return `${name}${target}`;
}

export function encodeCircuit(circuit: Circuit): string {
  const { numQubits, operations } = validateCircuit(circuit);
  return `${VERSION}.${numQubits}.${operations.map(encodeOp).join('_')}`;
}

function decodeOp(text: string, index: number): unknown {
  const single = SINGLE.exec(text);
  if (single) return { name: single[1], target: Number(single[2]), control: null, angle: null };

  const rotation = ROTATION.exec(text);
  if (rotation) {
    const angle = Number(rotation[3]);
    if (!Number.isFinite(angle)) {
      throw new Error(`Operation ${index + 1} in this circuit link has an angle that is too large.`);
    }
    return { name: rotation[1], target: Number(rotation[2]), control: null, angle };
  }

  const controlled = CONTROLLED.exec(text);
  if (controlled) {
    return {
      name: controlled[1],
      target: Number(controlled[3]),
      control: Number(controlled[2]),
      angle: null,
    };
  }
  throw new Error(`Operation ${index + 1} in this circuit link is not valid.`);
}

// input is untrusted. messages give positions and limits, never the text itself.
export function decodeCircuit(text: string): Circuit {
  if (text.length > MAX_ENCODED_LENGTH) {
    throw new Error(`This circuit link is too long. The limit is ${MAX_ENCODED_LENGTH} characters.`);
  }
  const versionEnd = text.indexOf('.');
  const qubitsEnd = text.indexOf('.', versionEnd + 1);
  if (versionEnd < 0 || qubitsEnd < 0) throw new Error('This circuit link is incomplete.');
  if (text.slice(0, versionEnd) !== VERSION) {
    throw new Error('This circuit link uses a format this page does not support.');
  }

  const qubits = text.slice(versionEnd + 1, qubitsEnd);
  if (!QUBIT_COUNT.test(qubits)) throw new Error('This circuit link has an invalid qubit count.');

  // later dots belong to angles.
  const body = text.slice(qubitsEnd + 1);
  const parts = body === '' ? [] : body.split('_');
  if (parts.length > MAX_OPERATIONS) {
    throw new Error(`This circuit link has too many operations. The limit is ${MAX_OPERATIONS}.`);
  }
  const operations = parts.map(decodeOp);
  try {
    return validateCircuit({ numQubits: Number(qubits), operations });
  } catch (error) {
    // the grammar already bounds every value, so the reason is short.
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`This circuit link is not valid (${reason}).`);
  }
}

function clampStep(step: number, last: number): number {
  return Math.min(last, Math.max(0, step));
}

function isShareParam(segment: string): boolean {
  const params = new URLSearchParams(segment);
  return params.has('c') || params.has('step');
}

export function buildShareUrl(base: string, circuit: Circuit, step?: number): string {
  const url = new URL(base);
  // edit the raw query: searchParams.set would rewrite other parameters and escape `~`.
  const query = url.search.slice(1).split('&').filter((part) => part !== '' && !isShareParam(part));
  query.push(`c=${encodeCircuit(circuit)}`);
  if (step !== undefined) {
    if (!Number.isInteger(step)) throw new Error('The step must be a whole number.');
    query.push(`step=${clampStep(step, circuit.operations.length)}`);
  }
  url.search = query.join('&');
  url.hash = '';
  return url.href;
}

export function parseShareUrl(url: string): { circuit: Circuit; step: number } | null {
  const params = new URL(url).searchParams;
  const encoded = params.getAll('c');
  if (encoded.length === 0) return null;
  const steps = params.getAll('step');
  if (encoded.length > 1 || steps.length > 1) {
    throw new Error('This link has more than one circuit or step.');
  }

  const circuit = decodeCircuit(encoded[0]);
  const last = circuit.operations.length;
  if (steps.length === 0) return { circuit, step: last };
  if (!STEP.test(steps[0])) throw new Error('The step in this circuit link is not a whole number.');
  return { circuit, step: clampStep(Number(steps[0]), last) };
}
