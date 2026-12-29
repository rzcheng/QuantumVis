// circuit edits as pure transitions, so history and selection always change together.
import { insertGate, moveGate, removeGate, replaceGate, setNumQubits } from '../model/circuit';
import { createHistory, pushHistory, redo, undo, type History } from '../model/history';
import type { Circuit, GateOp } from '../types';

export interface EditorState {
  readonly history: History;
  readonly selected: number | null;
}

export type EditorAction =
  | { readonly type: 'insert'; readonly index: number; readonly op: GateOp }
  | { readonly type: 'move'; readonly from: number; readonly to: number; readonly op: GateOp }
  | { readonly type: 'remove'; readonly index: number }
  | { readonly type: 'replace'; readonly index: number; readonly op: GateOp; readonly coalesceKey?: string }
  | { readonly type: 'qubits'; readonly count: number }
  | { readonly type: 'load'; readonly circuit: Circuit }
  | { readonly type: 'select'; readonly index: number | null }
  | { readonly type: 'undo' | 'redo' | 'clear' };

export function createEditor(circuit: Circuit): EditorState {
  return { history: createHistory(circuit), selected: null };
}

function sameGate(a: GateOp, b: GateOp): boolean {
  return a.name === b.name && a.target === b.target && a.control === b.control && Object.is(a.angle, b.angle);
}

// one history step changes a gate in place or moves it. the selection follows that gate, or is dropped.
export function keptSelection(before: Circuit, after: Circuit, selected: number | null): number | null {
  const [old, now] = [before.operations, after.operations];
  if (selected === null || old.length !== now.length) return null;
  const changed = old.flatMap((op, index) => (sameGate(op, now[index]) ? [] : [index]));
  const first = changed[0];
  const last = changed[changed.length - 1];
  if (first === undefined || selected < first || selected > last) return selected;
  if (first === last) return old[first].name === now[first].name ? selected : null;
  // a move shifts every other gate in the changed range by one place.
  const shifted = (offset: 1 | -1) => old.slice(first, last + 1).every((op, position) => {
    const to = first + position + offset;
    return to < first || to > last || sameGate(op, now[to]);
  });
  if (shifted(-1) && old[first].name === now[last].name) return selected === first ? last : selected - 1;
  if (shifted(1) && old[last].name === now[first].name) return selected === last ? first : selected + 1;
  return null;
}

function withHistory(state: EditorState, history: History): EditorState {
  return { history, selected: keptSelection(state.history.present, history.present, state.selected) };
}

export function reduceEditor(state: EditorState, action: EditorAction): EditorState {
  const { history, selected } = state;
  const circuit = history.present;
  switch (action.type) {
    case 'insert':
      return {
        history: pushHistory(history, insertGate(circuit, action.index, action.op)),
        selected: action.index,
      };
    case 'move':
      return {
        history: pushHistory(history, moveGate(circuit, action.from, action.to, action.op)),
        selected: landingIndex(action.from, action.to),
      };
    case 'remove': {
      const next = selected === null || selected === action.index ? null
        : selected > action.index ? selected - 1 : selected;
      return { history: pushHistory(history, removeGate(circuit, action.index)), selected: next };
    }
    case 'replace':
      return { ...state, history: pushHistory(history, replaceGate(circuit, action.index, action.op), action.coalesceKey) };
    case 'qubits':
      return withHistory(state, pushHistory(history, setNumQubits(circuit, action.count)));
    case 'load':
      return { history: pushHistory(history, action.circuit), selected: null };
    case 'clear':
      return { history: pushHistory(history, { numQubits: circuit.numQubits, operations: [] }), selected: null };
    case 'undo':
      return withHistory(state, undo(history));
    case 'redo':
      return withHistory(state, redo(history));
    case 'select':
      return { ...state, selected: action.index !== null && action.index in circuit.operations ? action.index : null };
  }
}

// `to` is a gap in the original list; this is the index the gate ends up at.
export function landingIndex(from: number, to: number): number {
  return to > from ? to - 1 : to;
}
