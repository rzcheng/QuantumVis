import { keyGates } from '../../src/playground/components/builder/gateKeys';
import { expect, test } from '@playwright/test';
import {
  COLUMN, FIELD_PAD, LABEL_WIDTH, MARKER_HEIGHT, ROW,
  appliedShare, columnLeft, cursorPosition, edgeScroll, fieldWidth, followCursor, gapForMove,
  gateSpan, partAt, previewColumn, relocateGate, resolveDrop, rowCenter, tileAngle,
} from '../../src/playground/components/builder/geometry';
import type { BoardFrame } from '../../src/playground/components/builder/geometry';
import { createGate, insertGate, moveGate, validateGate } from '../../src/playground/model/circuit';
import type { Circuit, GateOp } from '../../src/playground/types';

const frame = (scrollLeft = 0, qubits = 3, width = 600): BoardFrame => ({
  left: 100, top: 200, width, height: qubits * ROW + MARKER_HEIGHT, scrollLeft,
});
const at = (column: number, qubit: number, scrollLeft = 0) => ({
  x: 100 + LABEL_WIDTH + columnLeft(column) + COLUMN / 2 - scrollLeft,
  y: 200 + rowCenter(qubit),
});
const cx = (control: number, target: number): GateOp => ({ name: 'CX', control, target, angle: null });

test('a drop lands in the column and wire under the pointer', () => {
  for (let column = 0; column <= 5; column++) {
    for (let qubit = 0; qubit < 3; qubit++) {
      expect(resolveDrop(at(column, qubit), frame(), 3, 5, null)).toEqual({ column, qubit });
    }
  }
});

test('column boundaries belong to the column on their right', () => {
  const edge = 100 + LABEL_WIDTH + columnLeft(2);
  expect(resolveDrop({ x: edge - 0.5, y: 210 }, frame(), 3, 5, null)?.column).toBe(1);
  expect(resolveDrop({ x: edge, y: 210 }, frame(), 3, 5, null)?.column).toBe(2);
});

test('scrolling shifts the resolved column', () => {
  expect(resolveDrop(at(40, 1, 1900), frame(1900), 3, 128, null)).toEqual({ column: 40, qubit: 1 });
  expect(resolveDrop({ x: 105, y: 210 }, frame(1900), 3, 128, null)?.column)
    .toBe(Math.floor((1900 - FIELD_PAD) / COLUMN));
});

test('empty space past the end appends, and a lifted gate has one fewer column', () => {
  expect(resolveDrop(at(8, 0), frame(), 3, 2, null)?.column).toBe(2);
  expect(resolveDrop(at(8, 0), frame(), 3, 2, 0)?.column).toBe(1);
  expect(resolveDrop(at(8, 0), frame(), 3, 1, 0)?.column).toBe(0);
  expect(resolveDrop(at(3, 0), frame(), 3, 0, null)?.column).toBe(0);
});

test('labels, step numbers, and a little slack still count as the board', () => {
  expect(resolveDrop({ x: 101, y: 201 }, frame(), 3, 2, null)).toEqual({ column: 0, qubit: 0 });
  expect(resolveDrop({ x: 300, y: 200 + 3 * ROW + 20 }, frame(), 3, 2, null)?.qubit).toBe(2);
  expect(resolveDrop({ x: 300, y: 190 }, frame(), 3, 2, null)?.qubit).toBe(0);
});

test('points well outside on any side are off the board', () => {
  const bottom = 200 + 3 * ROW + MARKER_HEIGHT;
  for (const point of [{ x: 80, y: 220 }, { x: 720, y: 220 }, { x: 300, y: 180 }, { x: 300, y: bottom + 20 }]) {
    expect(resolveDrop(point, frame(), 3, 2, null)).toBeNull();
  }
});

test('the previewed order is the order moveGate produces', () => {
  const operations = [0, 1, 2, 3, 4].map(k => ({ ...createGate('RZ', 0, 3), angle: k }));
  const circuit: Circuit = { numQubits: 3, operations };
  for (let from = 0; from < 5; from++) {
    for (let column = 0; column < 5; column++) {
      const result = moveGate(circuit, from, gapForMove(from, column));
      expect(result.operations[column]).toEqual(operations[from]);
      operations.forEach((op, index) => {
        if (index !== from) expect(result.operations[previewColumn(index, from, column)]).toEqual(op);
      });
    }
  }
});

test('the previewed order is the order insertGate produces', () => {
  const operations = [0, 1, 2].map(k => ({ ...createGate('RZ', 0, 1), angle: k }));
  const circuit: Circuit = { numQubits: 1, operations };
  for (let column = 0; column <= 3; column++) {
    const result = insertGate(circuit, column, createGate('H', 0, 1));
    expect(result.operations[column].name).toBe('H');
    operations.forEach((op, index) => {
      expect(result.operations[previewColumn(index, null, column)]).toEqual(op);
    });
  }
});

test('taking a gate off the board closes its column', () => {
  expect([0, 1, 3, 4].map(index => previewColumn(index, 2, null))).toEqual([0, 1, 2, 3]);
});

test('single gates change wire and keep their angle', () => {
  const op = { ...createGate('RY', 0, 3), angle: 1.25 };
  expect(relocateGate(op, 'target', 2)).toEqual({ ...op, target: 2 });
  expect(relocateGate(op, 'target', 0)).toBe(op);
});

test('moving a target keeps the control unless they collide', () => {
  expect(relocateGate(cx(0, 1), 'target', 2)).toEqual(cx(0, 2));
  expect(relocateGate(cx(0, 1), 'target', 0)).toEqual(cx(1, 0));
  expect(relocateGate(cx(0, 2), 'control', 1)).toEqual(cx(1, 2));
  expect(relocateGate(cx(0, 2), 'control', 2)).toEqual(cx(2, 0));
});

test('every relocation of a controlled gate is valid', () => {
  for (let n = 2; n <= 6; n++) {
    for (let control = 0; control < n; control++) {
      for (let target = 0; target < n; target++) {
        if (control === target) continue;
        for (let qubit = 0; qubit < n; qubit++) {
          for (const part of ['target', 'control'] as const) {
            const moved = relocateGate(cx(control, target), part, qubit);
            expect(validateGate(moved, n)).toEqual(moved);
            expect(moved[part]).toBe(qubit);
          }
        }
      }
    }
  }
});

test('a press takes hold of the nearer end of a controlled gate', () => {
  expect(gateSpan(cx(3, 1))).toEqual({ top: 1, rows: 3 });
  expect(partAt(cx(3, 1), rowCenter(0))).toBe('target');
  expect(partAt(cx(3, 1), rowCenter(1))).toBe('target');
  expect(partAt(cx(3, 1), rowCenter(2))).toBe('control');
  expect(partAt(cx(0, 1), rowCenter(0))).toBe('control');
  expect(partAt(createGate('H', 2, 3), 10)).toBe('target');
});

test('the cursor follows a transition in both directions', () => {
  expect(cursorPosition(3, null)).toBe(3);
  expect(cursorPosition(3, { from: 3, to: 4, t: 0.25 })).toBe(3.25);
  expect(cursorPosition(3, { from: 3, to: 2, t: 0.25 })).toBe(2.75);
  expect(cursorPosition(3, { from: 3, to: 4, t: 1.5 })).toBe(4);
  expect([1, 2, 3].map(index => appliedShare(index, 2.25))).toEqual([1, 0.25, 0]);
});

test('edge scrolling grows toward the edge and stops elsewhere', () => {
  const view = frame(500);
  const y = 220;
  expect(edgeScroll({ x: 400, y }, view, 16)).toBeCloseTo(0, 12);
  const near = edgeScroll({ x: 670, y }, view, 16);
  const nearer = edgeScroll({ x: 695, y }, view, 16);
  expect(near).toBeGreaterThan(0);
  expect(nearer).toBeGreaterThan(near);
  expect(edgeScroll({ x: 705, y }, view, 16)).toBe(edgeScroll({ x: 700, y }, view, 16));
  expect(edgeScroll({ x: 100 + LABEL_WIDTH + 5, y }, view, 16)).toBeLessThan(0);
  expect(edgeScroll({ x: 695, y: 100 }, view, 16)).toBe(0);
});

test('following the cursor scrolls only as far as needed', () => {
  expect(followCursor(2, 0, 600)).toBe(0);
  for (const view of [300, 600, 1000]) {
    for (let cursor = 0; cursor <= 128; cursor += 0.5) {
      for (const start of [0, 800, 6000]) {
        const next = followCursor(cursor, start, view);
        const x = columnLeft(cursor) - next;
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(view - LABEL_WIDTH);
        expect(followCursor(cursor, next, view)).toBeCloseTo(next, 9);
      }
    }
  }
  expect(fieldWidth(128)).toBeGreaterThan(columnLeft(128));
});

test('tile angles stay within five characters and a sign', () => {
  const cases: readonly (readonly [number, string])[] = [
    [0, '0'], [Math.PI / 2, 'π/2'], [(-3 * Math.PI) / 4, '−3π/4'], [1, '1.00'], [-2.5, '−2.50'], [99.96, '100.0'],
    [1000, '1000'], [-12345, '−12345'], [99999.7, '1e5'], [1e6, '1e6'], [123456, '1.2e5'], [1e15, '1e15'],
    [123456789012345680000, '1e20'], [-1.2346e20, '−1e20'], [1e21, '1e21'], [1.7e100, '2e100'], [Number.MAX_VALUE, '2e308'], [-1e308, '−1e308'],
  ];
  for (const [angle, text] of cases) expect(tileAngle(angle)).toBe(text);
  for (let power = -320; power <= 307; power++) {
    for (const lead of [1, 3.7, 9.96]) {
      const size = tileAngle(lead * 10 ** power);
      expect(size.length).toBeLessThanOrEqual(5);
      expect(tileAngle(-lead * 10 ** power).length).toBeLessThanOrEqual(6);
    }
  }
});

test('gate keys follow a gate through moves, edits, undo and removal', () => {
  const gate = (name: 'H' | 'X' | 'Y') => createGate(name, 0, 2);
  const [h, x, y] = [gate('H'), gate('X'), gate('Y')];
  const start = keyGates([h, x, y], null);
  expect(start.keys).toEqual([0, 1, 2]);
  // moveGate and replaceGate rebuild the edited gate.
  const moved = keyGates([x, gate('H'), y], start);
  expect(moved.keys).toEqual([1, 0, 2]);
  expect(keyGates([h, x, y], moved).keys).toEqual([0, 1, 2]);
  expect(keyGates([h, { ...x, target: 1 }, y], start).keys).toEqual([0, 1, 2]);
  expect(keyGates([h, y], start).keys).toEqual([0, 2]);
  expect(keyGates([h, gate('X'), x, y], start).keys).toEqual([0, 3, 1, 2]);
  // another circuit starts over.
  expect(keyGates([gate('H'), gate('X'), gate('Y')], start).keys).toEqual([3, 4, 5]);
  expect(keyGates([x, y, h], keyGates([h, h], null)).keys).toEqual([2, 3, 0]);
});
