import { applyFractionalGate } from '../sim/fractional';
import type { Circuit, QuantumState } from '../types';

// t is progress from `from` (0) to `to` (1) in either direction.
export interface Transition {
  readonly from: number;
  readonly to: number;
  readonly t: number;
}

// the power of the moving gate: rises from 0 to 1 going forward, falls from 1 to 0 going back.
export function gateExponent({ from, to, t }: Transition): number {
  return to > from ? t : 1 - t;
}

function checkStep(step: number, last: number): void {
  if (!Number.isInteger(step) || step < 0 || step > last) {
    throw new RangeError(`step must be an integer from 0 to ${last}`);
  }
}

// `prefixes` comes from runPrefixes(circuit). `step` is used only when nothing is moving.
export function stateAt(
  prefixes: readonly QuantumState[],
  circuit: Circuit,
  step: number,
  transition: Transition | null,
): QuantumState {
  const last = circuit.operations.length;
  if (prefixes.length !== last + 1) throw new RangeError('prefixes do not match the circuit');
  if (transition === null) {
    checkStep(step, last);
    return prefixes[step];
  }
  const { from, to, t } = transition;
  checkStep(from, last);
  checkStep(to, last);
  if (Math.abs(from - to) !== 1) throw new RangeError('a transition must cover exactly one operation');
  if (Number.isNaN(t)) throw new RangeError('transition progress must be a number');
  // endpoints are the stored states themselves, never a rounded copy.
  if (t <= 0) return prefixes[from];
  if (t >= 1) return prefixes[to];
  const before = Math.min(from, to);
  return applyFractionalGate(prefixes[before], circuit.operations[before], gateExponent(transition));
}
