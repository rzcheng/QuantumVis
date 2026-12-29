import { expect, test } from '@playwright/test';
import {
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  redo,
  undo,
} from '../../src/playground/model/history';
import type { History } from '../../src/playground/model/history';
import type { Circuit } from '../../src/playground/types';

function rx(angle: number): Circuit {
  return { numQubits: 1, operations: [{ name: 'RX', target: 0, control: null, angle }] };
}

function presentAngle(history: History): number | null {
  return history.present.operations[0].angle;
}

function pushAll(history: History, angles: readonly number[], key?: string): History {
  return angles.reduce((current, angle) => pushHistory(current, rx(angle), key), history);
}

test('undo and redo walk the same edits', () => {
  const start = createHistory(rx(0));
  expect([canUndo(start), canRedo(start)]).toEqual([false, false]);
  expect(undo(start)).toBe(start);
  expect(redo(start)).toBe(start);

  let history = pushAll(start, [1, 2, 3]);
  const seen = [presentAngle(history)];
  while (canUndo(history)) seen.push(presentAngle((history = undo(history))));
  while (canRedo(history)) seen.push(presentAngle((history = redo(history))));
  expect(seen).toEqual([3, 2, 1, 0, 1, 2, 3]);
  expect(start.past).toEqual([]);
  expect(presentAngle(start)).toBe(0);
});

test('a new edit discards redo, an equal circuit does not', () => {
  const history = undo(pushAll(createHistory(rx(0)), [1, 2]));
  expect(pushHistory(history, rx(1))).toBe(history);
  expect(canRedo(history)).toBe(true);
  const edited = pushHistory(history, rx(9));
  expect(canRedo(edited)).toBe(false);
  expect(presentAngle(undo(edited))).toBe(1);
});

test('keeps the latest 100 undo entries', () => {
  const angles = Array.from({ length: 150 }, (_, index) => index + 1);
  let history = pushAll(createHistory(rx(0)), angles);
  expect(history.past).toHaveLength(100);
  let count = 0;
  while (canUndo(history)) {
    history = undo(history);
    count++;
  }
  expect(count).toBe(100);
  expect(presentAngle(history)).toBe(50);
  while (canRedo(history)) history = redo(history);
  expect(presentAngle(history)).toBe(150);
  expect(history.past).toHaveLength(100);
});

test('consecutive edits with one key become one undo entry', () => {
  const history = pushAll(createHistory(rx(0)), [1, 2, 3], 'angle:0');
  expect(history.past).toHaveLength(1);
  expect(presentAngle(history)).toBe(3);
  expect(presentAngle(undo(history))).toBe(0);
  expect(presentAngle(redo(undo(history)))).toBe(3);
});

test('a different key or an unkeyed edit starts a new entry', () => {
  let history = pushAll(createHistory(rx(0)), [1, 2], 'a');
  history = pushAll(history, [3, 4], 'b');
  history = pushAll(history, [5, 6]);
  history = pushAll(history, [7, 8], 'b');
  expect(history.past.map((circuit) => circuit.operations[0].angle)).toEqual([0, 2, 4, 5, 6]);
});

test('undo and redo end a coalesced run', () => {
  const dragged = pushAll(createHistory(rx(0)), [1, 2], 'a');
  const afterRedo = pushHistory(redo(undo(dragged)), rx(3), 'a');
  expect(afterRedo.past).toHaveLength(2);
  const afterUndo = pushHistory(undo(dragged), rx(3), 'a');
  expect(presentAngle(undo(afterUndo))).toBe(0);
  expect(canRedo(afterUndo)).toBe(false);
});

test('dragging back to the start leaves no empty undo entry', () => {
  const before = pushHistory(createHistory(rx(0)), rx(1));
  const returned = pushAll(before, [2, 3, 1], 'a');
  expect(returned.past).toHaveLength(1);
  expect(presentAngle(returned)).toBe(1);
  // the same drag can continue and still undo to its start.
  const continued = pushAll(returned, [4, 5], 'a');
  expect(presentAngle(undo(continued))).toBe(1);
  expect(presentAngle(undo(undo(continued)))).toBe(0);
});
