// react keys that follow a gate through edits, so its element and focus survive a move or an angle change.
import type { GateOp } from '../../types';

export interface KeyedGates {
  readonly operations: readonly GateOp[];
  readonly keys: readonly number[];
  readonly next: number;
}

export function keyGates(operations: readonly GateOp[], before: KeyedGates | null): KeyedGates {
  let next = before?.next ?? 0;
  const old = before?.operations ?? [];
  const used = new Set<number>();
  // untouched gates are the same objects. one object can appear twice, so each match is used once.
  const matches = operations.map(op => {
    const index = old.findIndex((other, at) => other === op && !used.has(at));
    if (index !== -1) used.add(index);
    return index;
  });
  // an edit rebuilds at most one gate, so a single leftover on each side is that gate.
  const added = matches.flatMap((match, index) => match === -1 ? [index] : []);
  const gone = old.flatMap((_, index) => used.has(index) ? [] : [index]);
  if (added.length === 1 && gone.length === 1 && operations[added[0]].name === old[gone[0]].name) {
    matches[added[0]] = gone[0];
  }
  const keys = matches.map(match => before !== null && match !== -1 ? before.keys[match] : next++);
  return { operations, keys, next };
}
