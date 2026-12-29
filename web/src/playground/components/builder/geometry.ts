// pure board layout, hit-testing, and drop resolution; lengths are css pixels.
import { formatAngle } from '../../model/circuit';
import type { GateOp } from '../../types';

export const COLUMN = 52;
export const ROW = 52;
export const LABEL_WIDTH = 46;
export const FIELD_PAD = 14;
export const MARKER_HEIGHT = 42;

// how far past the board edge a pointer may stray before it counts as off the board
export const EDGE_SLACK = 14;
const SCROLL_EDGE = 44;
const SCROLL_SPEED = 0.75;

export interface Point {
  readonly x: number;
  readonly y: number;
}

// the visible board in client coordinates, with its horizontal scroll position.
export interface BoardFrame {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly scrollLeft: number;
}

// `column` is the index the gate has after the edit.
export interface Drop {
  readonly column: number;
  readonly qubit: number;
}

export type GatePart = 'target' | 'control';

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function columnLeft(column: number): number {
  return FIELD_PAD + column * COLUMN;
}

export function rowCenter(qubit: number): number {
  return qubit * ROW + ROW / 2;
}

export function fieldWidth(operations: number): number {
  return columnLeft(operations + 1) + FIELD_PAD;
}

// null means off the board. a lifted gate leaves one fewer column to land in.
export function resolveDrop(
  point: Point,
  frame: BoardFrame,
  numQubits: number,
  operations: number,
  lifted: number | null,
): Drop | null {
  const x = point.x - frame.left;
  const y = point.y - frame.top;
  if (x < -EDGE_SLACK || x > frame.width + EDGE_SLACK) return null;
  if (y < -EDGE_SLACK || y > frame.height + EDGE_SLACK) return null;
  // the labels are sticky, so a pointer over them means the first visible column
  const visibleX = clamp(x - LABEL_WIDTH, 0, Math.max(0, frame.width - LABEL_WIDTH));
  const column = Math.floor((visibleX + frame.scrollLeft - FIELD_PAD) / COLUMN);
  const lastColumn = lifted === null ? operations : Math.max(0, operations - 1);
  return {
    column: clamp(column, 0, lastColumn),
    qubit: clamp(Math.floor(y / ROW), 0, numQubits - 1),
  };
}

// converts a final column into the insertion gap that `moveGate` expects.
export function gapForMove(from: number, column: number): number {
  return column > from ? column + 1 : column;
}

// where operation `index` sits while a gate is lifted out and/or a preview column is open.
export function previewColumn(index: number, lifted: number | null, opened: number | null): number {
  const closed = lifted !== null && index > lifted ? index - 1 : index;
  return opened !== null && closed >= opened ? closed + 1 : closed;
}

// moves one end of a gate. landing on the other end swaps them, which keeps the same pair of wires.
export function relocateGate(op: GateOp, part: GatePart, qubit: number): GateOp {
  if (op.control === null) return op.target === qubit ? op : { ...op, target: qubit };
  const moved = part === 'target' ? op.target : op.control;
  const other = part === 'target' ? op.control : op.target;
  if (moved === qubit) return op;
  const rest = other === qubit ? moved : other;
  return part === 'target'
    ? { ...op, target: qubit, control: rest }
    : { ...op, target: rest, control: qubit };
}

export function gateSpan(op: GateOp): { readonly top: number; readonly rows: number } {
  const other = op.control ?? op.target;
  const top = Math.min(op.target, other);
  return { top, rows: Math.abs(op.target - other) + 1 };
}

// which end of a placed gate a press at `y` (from the top of its span) takes hold of.
export function partAt(op: GateOp, y: number): GatePart {
  if (op.control === null) return 'target';
  const { top, rows } = gateSpan(op);
  const qubit = top + clamp(Math.floor(y / ROW), 0, rows - 1);
  return Math.abs(qubit - op.control) < Math.abs(qubit - op.target) ? 'control' : 'target';
}

// an angle in at most five characters, not counting the sign of a decimal.
export function tileAngle(angle: number): string {
  const text = formatAngle(angle);
  // numbers switch to their own long exponent, such as 1e+21
  const fits = (label: string) => label.length <= 5 && !label.includes('+');
  if (fits(text)) return text;
  const size = Math.abs(angle);
  let short = size.toFixed(size < 10 ? 2 : size < 100 ? 1 : 0);
  for (const digits of [1, 0]) {
    if (!fits(short)) short = size.toExponential(digits).replace('.0e', 'e').replace('+', '');
  }
  return angle < 0 ? `−${short}` : short;
}

export function sameDrop(a: Drop | null, b: Drop | null): boolean {
  return a === b || (a !== null && b !== null && a.column === b.column && a.qubit === b.qubit);
}

export function cursorPosition(
  step: number,
  transition: { readonly from: number; readonly to: number; readonly t: number } | null,
): number {
  if (transition === null) return step;
  return transition.from + (transition.to - transition.from) * clamp(transition.t, 0, 1);
}

// share of operation `index` that has been applied, 0 to 1.
export function appliedShare(index: number, cursor: number): number {
  return clamp(cursor - index, 0, 1);
}

// signed scroll distance for `elapsed` ms with the pointer held near a side edge.
export function edgeScroll(point: Point, frame: BoardFrame, elapsed: number): number {
  const y = point.y - frame.top;
  if (y < -EDGE_SLACK || y > frame.height + EDGE_SLACK) return 0;
  const left = point.x - (frame.left + LABEL_WIDTH);
  const right = frame.left + frame.width - point.x;
  const strength = (distance: number) => clamp((SCROLL_EDGE - distance) / SCROLL_EDGE, 0, 1);
  if (left < right) return -strength(left) * SCROLL_SPEED * elapsed;
  return strength(right) * SCROLL_SPEED * elapsed;
}

// scroll position that keeps the cursor in view; returns the current one if it already is.
export function followCursor(cursor: number, scrollLeft: number, viewWidth: number): number {
  const x = columnLeft(cursor);
  const visible = viewWidth - LABEL_WIDTH;
  const margin = Math.min(COLUMN * 1.5, visible / 3);
  if (x - margin < scrollLeft) return Math.max(0, x - margin);
  if (x + margin > scrollLeft + visible) return x + margin - visible;
  return scrollLeft;
}
