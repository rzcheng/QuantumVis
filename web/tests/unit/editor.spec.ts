import { expect, test } from '@playwright/test';
import { createGate } from '../../src/playground/model/circuit';
import { createEditor, landingIndex, reduceEditor, type EditorAction, type EditorState } from '../../src/playground/workspace/editor';
import { DEFAULT_START, readStart } from '../../src/playground/workspace/initial';

const names = (state: EditorState) => state.history.present.operations.map(op => op.name).join(' ');
const run = (...actions: EditorAction[]) => actions.reduce(reduceEditor, createEditor({
  numQubits: 3,
  operations: [createGate('H', 0, 3), createGate('RX', 1, 3), createGate('CX', 2, 3)],
}));

test('inserting and moving select the edited gate', () => {
  const inserted = run({ type: 'insert', index: 1, op: createGate('X', 0, 3) });
  expect([names(inserted), inserted.selected]).toEqual(['H X RX CX', 1]);
  for (const from of [0, 1, 2]) for (const to of [0, 1, 2, 3]) {
    const op = run().history.present.operations[from];
    const moved = run({ type: 'move', from, to, op });
    expect(moved.selected).toBe(landingIndex(from, to));
    expect(moved.history.present.operations[moved.selected!].name).toBe(op.name);
  }
});

test('removing keeps the selection on the same gate or clears it', () => {
  const after = (index: number) => run({ type: 'select', index: 1 }, { type: 'remove', index }).selected;
  expect([after(0), after(1), after(2)]).toEqual([0, null, 1]);
});

test('undo keeps an edited gate selected but drops a selection that no longer fits', () => {
  const rx = { ...createGate('RX', 1, 3), angle: 0.25 };
  const angle = run({ type: 'select', index: 1 }, { type: 'replace', index: 1, op: rx }, { type: 'undo' });
  expect(angle.selected).toBe(1);
  expect(angle.history.present.operations[1].angle).toBe(Math.PI / 2);
  expect(run({ type: 'insert', index: 3, op: createGate('X', 0, 3) }, { type: 'undo' }).selected).toBeNull();
  expect(run({ type: 'select', index: 2 }, { type: 'qubits', count: 2 }).selected).toBeNull();
  expect(run({ type: 'select', index: 9 }).selected).toBeNull();
});

test('a shared link sets the start, and a bad one falls back with a message', () => {
  const base = 'https://example.org/QuantumVis/playground/';
  expect(readStart(base)).toBe(DEFAULT_START);
  expect(readStart(`${base}?c=1.2.H1&step=0`)).toMatchObject({ step: 0, linkError: null, circuit: { numQubits: 2 } });
  for (const query of ['?c=', '?c=2.2.H0', '?c=1.2.H7', '?c=1.2.H0&step=x', '?c=1.1.H0&c=1.1.X0']) {
    const start = readStart(base + query);
    expect(start.circuit).toBe(DEFAULT_START.circuit);
    expect(start.linkError).toMatch(/link/);
  }
});
