// puts the difference between two circuits into words, for undo and redo.
import type { Circuit, GateOp } from '../types';
import { circuitsEqual, gateLabel, gatesEqual, insertGate, moveGate, removeGate, setNumQubits } from './circuit';

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

// the first and last indexes where two lists differ, counted in the longer one.
function difference(a: readonly GateOp[], b: readonly GateOp[]) {
  const shorter = Math.min(a.length, b.length);
  let start = 0;
  while (start < shorter && gatesEqual(a[start], b[start])) start += 1;
  let tail = 0;
  while (tail < shorter - start && gatesEqual(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail += 1;
  return { start, end: Math.max(a.length, b.length) - 1 - tail };
}

function describeSameLength(before: Circuit, after: Circuit, start: number, end: number): string | null {
  const was = before.operations;
  const is = after.operations;
  if (start === end) return `step ${start + 1} changed from ${gateLabel(was[start])} to ${gateLabel(is[start])}`;
  for (const [from, to] of [[start, end], [end, start]]) {
    // a move can also change the wire, so the gate may differ at its destination.
    if (was[from].name !== is[to].name) continue;
    const moved = moveGate(before, from, to > from ? to + 1 : to, is[to]);
    if (circuitsEqual(moved, after)) return `${gateLabel(is[to])} moved from step ${from + 1} to step ${to + 1}`;
  }
  return null;
}

// a sentence fragment such as "X on q0 added as step 2"; empty when nothing changed.
export function describeChange(before: Circuit, after: Circuit): string {
  if (circuitsEqual(before, after)) return '';
  const was = before.operations;
  const is = after.operations;
  if (before.numQubits !== after.numQubits) {
    if (circuitsEqual(setNumQubits(before, after.numQubits), after)) {
      const dropped = was.length - is.length;
      return `number of qubits changed from ${before.numQubits} to ${after.numQubits}${
        dropped > 0 ? `, ${count(dropped, 'gate')} removed` : ''}`;
    }
  } else {
    const { start, end } = difference(was, is);
    if (is.length === was.length + 1 && circuitsEqual(insertGate(before, start, is[start]), after)) {
      return `${gateLabel(is[start])} added as step ${start + 1}`;
    }
    if (is.length === was.length - 1 && circuitsEqual(removeGate(before, start), after)) {
      return `${gateLabel(was[start])} removed from step ${start + 1}`;
    }
    if (is.length === 0) return `${count(was.length, 'gate')} cleared`;
    const change = is.length === was.length ? describeSameLength(before, after, start, end) : null;
    if (change !== null) return change;
  }
  return `circuit replaced with ${count(after.numQubits, 'qubit')} and ${count(is.length, 'gate')}`;
}
