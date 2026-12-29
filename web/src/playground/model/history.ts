// immutable undo history for circuit edits.
import type { Circuit } from '../types';
import { circuitsEqual } from './circuit';

export interface History {
  readonly past: readonly Circuit[];
  readonly present: Circuit;
  readonly future: readonly Circuit[];
  // key of the edit that produced `present`; undo and redo clear it.
  readonly coalesceKey?: string;
}

const MAX_UNDO = 100;

export function createHistory(circuit: Circuit): History {
  return { past: [], present: circuit, future: [] };
}

export function pushHistory(history: History, circuit: Circuit, coalesceKey?: string): History {
  if (circuitsEqual(history.present, circuit)) return history;
  if (coalesceKey === undefined || coalesceKey !== history.coalesceKey) {
    const past = [...history.past, history.present].slice(-MAX_UNDO);
    return { past, present: circuit, future: [], coalesceKey };
  }
  const start = history.past.at(-1);
  if (start !== undefined && circuitsEqual(start, circuit)) {
    // dragged back to where it began: drop the entry so undo never does nothing.
    return { past: history.past.slice(0, -1), present: start, future: [] };
  }
  return { ...history, present: circuit, future: [] };
}

export function canUndo(history: History): boolean {
  return history.past.length > 0;
}

export function canRedo(history: History): boolean {
  return history.future.length > 0;
}

// the next circuit to redo sits at the front of `future`.
export function undo(history: History): History {
  const previous = history.past.at(-1);
  if (previous === undefined) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redo(history: History): History {
  const [next, ...future] = history.future;
  if (next === undefined) return history;
  return { past: [...history.past, history.present], present: next, future };
}
