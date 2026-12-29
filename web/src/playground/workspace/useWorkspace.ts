import { useCallback, useEffect, useLayoutEffect, useReducer } from 'react';
import { canRedo, canUndo } from '../model/history';
import { usePlayback } from '../playback/usePlayback';
import type { Circuit, GateOp } from '../types';
import { createEditor, landingIndex, reduceEditor } from './editor';

// joins the editor to playback, so every edit also leaves the cursor somewhere useful.
export function useWorkspace(initial: Circuit, initialStep: number) {
  const [{ history, selected, travel }, dispatch] = useReducer(reduceEditor, initial, createEditor);
  const circuit = history.present;
  const playback = usePlayback(circuit);
  const { step, seek, next } = playback;
  const count = circuit.operations.length;
  const atEnd = step === count;

  useLayoutEffect(() => { seek(initialStep); }, [initialStep, seek]);

  // seeks queued in the same event clamp to the edited circuit.
  const keepCursor = useCallback(() => { if (atEnd) seek(Infinity); }, [atEnd, seek]);
  // plays the edited gate once, from the state before it to the state after it.
  const showGate = useCallback((index: number) => { seek(index); next(); }, [next, seek]);

  const insert = useCallback((index: number, op: GateOp) => {
    dispatch({ type: 'insert', index, op });
    showGate(index);
  }, [showGate]);
  const move = useCallback((from: number, to: number, op: GateOp) => {
    dispatch({ type: 'move', from, to, op });
    showGate(landingIndex(from, to));
  }, [showGate]);
  const remove = useCallback((index: number) => {
    dispatch({ type: 'remove', index });
    seek(step > index ? step - 1 : step);
  }, [seek, step]);
  const replace = useCallback((index: number, op: GateOp, coalesceKey?: string) => {
    dispatch({ type: 'replace', index, op, coalesceKey });
    // an angle change is visible only once the gate has been applied.
    seek(Math.max(step, index + 1));
  }, [seek, step]);
  const setQubits = useCallback((value: number) => {
    dispatch({ type: 'qubits', count: value });
    keepCursor();
  }, [keepCursor]);
  const load = useCallback((value: Circuit, cursor = 0) => {
    dispatch({ type: 'load', circuit: value });
    seek(cursor);
  }, [seek]);
  const undo = useCallback(() => { dispatch({ type: 'undo' }); keepCursor(); }, [keepCursor]);
  const redo = useCallback(() => { dispatch({ type: 'redo' }); keepCursor(); }, [keepCursor]);
  const clear = useCallback(() => dispatch({ type: 'clear' }), []);
  const select = useCallback((index: number | null) => dispatch({ type: 'select', index }), []);

  return {
    circuit, selected, travel, playback, canUndo: canUndo(history), canRedo: canRedo(history),
    insert, move, remove, replace, setQubits, load, undo, redo, clear, select,
  };
}

const TEXT_ENTRY = 'textarea, [contenteditable]:not([contenteditable="false"]), '
  + 'input:not([type="range"], [type="checkbox"], [type="radio"], [type="button"])';

// ctrl or cmd with z, shift+z or y. text fields keep their own undo.
export function useUndoKeys(undo: () => void, redo: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey)) return;
      if (event.target instanceof Element && event.target.closest(TEXT_ENTRY)) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && !(key === 'y' && event.ctrlKey && !event.shiftKey)) return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [redo, undo]);
}
