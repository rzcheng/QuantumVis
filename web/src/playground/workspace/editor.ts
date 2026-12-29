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

// a selection survives only when it still points at the same kind of gate.
function keptSelection(before: Circuit, after: Circuit, selected: number | null): number | null {
  if (selected === null || before.operations.length !== after.operations.length) return null;
  return before.operations[selected]?.name === after.operations[selected]?.name ? selected : null;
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
