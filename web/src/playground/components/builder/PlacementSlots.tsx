import { memo, useState } from 'react';
import type { KeyboardEvent, SyntheticEvent } from 'react';
import type { GateName } from '../../types';
import { COLUMN, ROW, columnLeft } from './geometry';
import type { Drop } from './geometry';

interface PlacementSlotsProps {
  readonly name: GateName;
  readonly numQubits: number;
  readonly operations: number;
  readonly initialQubit: number;
  readonly onPreview: (slot: Drop | null) => void;
  readonly onPlace: (slot: Drop) => void;
}

function slotOf(target: EventTarget): Drop | null {
  const slot = target instanceof Element ? target.closest<HTMLElement>('[data-column]') : null;
  return slot ? { column: Number(slot.dataset.column), qubit: Number(slot.dataset.qubit) } : null;
}

// one button per open position while a palette gate is armed. columns match drag and drop.
export const PlacementSlots = memo(function PlacementSlots({
  name, numQubits, operations, initialQubit, onPreview, onPlace,
}: PlacementSlotsProps) {
  const [last, setLast] = useState<Drop>({ column: operations, qubit: initialQubit });
  // undo or a removed qubit can take the last position away
  const stop = { column: Math.min(last.column, operations), qubit: Math.min(last.qubit, numQubits - 1) };

  const preview = (event: SyntheticEvent) => onPreview(slotOf(event.target));
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const from = slotOf(event.target);
    if (from === null || event.altKey || event.ctrlKey || event.metaKey) return;
    const moves: Readonly<Record<string, Drop>> = {
      ArrowLeft: { ...from, column: Math.max(0, from.column - 1) },
      ArrowRight: { ...from, column: Math.min(operations, from.column + 1) },
      ArrowUp: { ...from, qubit: Math.max(0, from.qubit - 1) },
      ArrowDown: { ...from, qubit: Math.min(numQubits - 1, from.qubit + 1) },
      Home: { ...from, column: 0 },
      End: { ...from, column: operations },
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.currentTarget.querySelector<HTMLElement>(
      `[data-column="${next.column}"][data-qubit="${next.qubit}"]`,
    )?.focus();
  };

  return <div className="cb-slots" role="group" aria-label={`Positions for ${name}. Use the arrow keys, then Enter.`}
    onKeyDown={onKeyDown} onPointerOver={preview} onPointerLeave={() => onPreview(null)}
    onFocus={event => { const slot = slotOf(event.target); if (slot) setLast(slot); onPreview(slot); }}
    onBlur={() => onPreview(null)}
    onClick={event => { event.stopPropagation(); const slot = slotOf(event.target); if (slot) onPlace(slot); }}>
    {Array.from({ length: operations + 1 }, (_, column) => Array.from({ length: numQubits }, (_, qubit) =>
      <button key={`${column}-${qubit}`} type="button" className="cb-slot" data-column={column} data-qubit={qubit}
        tabIndex={stop.column === column && stop.qubit === qubit ? 0 : -1}
        aria-label={`Place ${name} on q${qubit} as step ${column + 1}`}
        style={{
          left: columnLeft(column), top: qubit * ROW, height: ROW,
          ...(column === operations ? { right: 0 } : { width: COLUMN }),
        }} />))}
  </div>;
});
