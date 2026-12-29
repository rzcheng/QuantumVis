import { memo, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { gateLabel } from '../../model/circuit';
import type { GateOp } from '../../types';
import { GateSymbol } from './GateSymbol';
import { COLUMN, ROW, columnLeft, gateSpan } from './geometry';

interface BoardGateProps {
  readonly op: GateOp;
  readonly index: number;
  readonly column: number;
  // 0 upcoming, 1 applied, in between while the playhead crosses it
  readonly applied: number;
  readonly selected: boolean;
  readonly lifted: boolean;
  readonly tabStop: boolean;
  readonly describedBy: string;
  readonly onPress: (event: PointerEvent<HTMLButtonElement>, index: number) => void;
  readonly onChoose: (index: number) => void;
  readonly onKey: (event: KeyboardEvent, index: number) => void;
  // null when focus leaves
  readonly onFocus: (index: number | null, fromKeyboard: boolean) => void;
}

export const BoardGate = memo(function BoardGate({
  op, index, column, applied, selected, lifted, tabStop, describedBy, onPress, onChoose, onKey, onFocus,
}: BoardGateProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const shown = useRef({ index, column });
  // react moves some of the reordered elements in the document, which drops their css transition
  useLayoutEffect(() => {
    const from = shown.current;
    shown.current = { index, column };
    if (from.index === index || from.column === column || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    ref.current?.animate([from.column, column].map(at => ({ transform: `translateX(${columnLeft(at)}px)` })), { duration: 150, easing: 'ease-out' });
  }, [index, column]);
  const { top, rows } = gateSpan(op);
  const state = applied >= 1 ? 'applied' : applied > 0 ? 'active' : 'upcoming';
  return <button ref={ref} type="button" className={`cb-gate cb-${state}${selected ? ' cb-selected' : ''}${lifted ? ' cb-lifted' : ''}`}
    data-gate-index={index} data-state={state} aria-label={`Step ${index + 1}: ${gateLabel(op)}`}
    aria-pressed={selected} aria-describedby={describedBy} tabIndex={tabStop ? 0 : -1}
    style={{ width: COLUMN, height: rows * ROW, top: top * ROW, transform: `translateX(${columnLeft(column)}px)` }}
    onPointerDown={event => onPress(event, index)} onClick={event => { event.stopPropagation(); onChoose(index); }}
    onKeyDown={event => onKey(event, index)} onBlur={() => onFocus(null, false)}
    onFocus={event => onFocus(index, event.currentTarget.matches(':focus-visible'))}>
    <GateSymbol op={op} />
    {applied > 0 && <span className="cb-done" style={applied < 1 ? { clipPath: `inset(0 ${(1 - applied) * 100}% 0 0)` } : undefined}>
      <GateSymbol op={op} />
    </span>}
  </button>;
});
