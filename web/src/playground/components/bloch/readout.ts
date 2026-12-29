import type { BlochVector } from '../../types';
import { blochLength } from '../../sim/bloch';

// shorter vectors read 0.000 and are drawn as a centre marker.
export const ZERO_LENGTH = 5e-4;
// the length falls with the square of the entangling angle, so this sits just above rounding: 128 gates lose under 1e-14.
const ENTANGLED_MARGIN = 1e-12;

// the circuit state is always pure, so a short single-qubit vector means entanglement.
export function isEntangled(vector: BlochVector): boolean {
  return blochLength(vector) < 1 - ENTANGLED_MARGIN;
}

export function formatComponent(value: number): string {
  const text = Math.abs(value).toFixed(3);
  return value < 0 && Number(text) !== 0 ? `−${text}` : text;
}

// never rounds a vector that is short of the surface up to 1.
export function formatLength(vector: BlochVector): string {
  const text = blochLength(vector).toFixed(3);
  return isEntangled(vector) && text === '1.000' ? '>0.999' : text;
}

export function describeVector(label: string, vector: BlochVector): string {
  const { x, y, z } = vector;
  return `Bloch sphere for ${label}: x ${formatComponent(x)}, y ${formatComponent(y)}, z ${formatComponent(z)}, `
    + `length ${formatLength(vector)}${isEntangled(vector) ? ', entangled' : ''}`;
}

function joinNames(names: readonly string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export function explainLengths(vectors: readonly BlochVector[]): string {
  if (vectors.length === 1) return 'Length 1: a single qubit always sits on the surface.';
  const short = vectors.flatMap((vector, qubit) => (isEntangled(vector) ? [`q${qubit}`] : []));
  if (short.length === 0) return 'Every length is 1: no qubit is entangled.';
  if (short.length === 1) return `Shorter than 1: ${short[0]} is entangled with the rest.`;
  return `Shorter than 1: ${short.length === vectors.length && short.length > 2 ? 'every qubit' : joinNames(short)} ${
    short.length === vectors.length && short.length > 2 ? 'is' : 'are each'} entangled with the rest.`;
}
