import { ROW, columnLeft, rowCenter } from './geometry';

// wires up to the cursor are drawn heavier, so progress reads without colour.
export function Playhead({ cursor, numQubits, moving }: { cursor: number; numQubits: number; moving: boolean }) {
  const x = columnLeft(cursor);
  const className = moving ? ' cb-moving' : '';
  return <div aria-hidden="true">
    {Array.from({ length: numQubits }, (_, qubit) => <span key={qubit} className={`cb-wire-done${className}`}
      style={{ top: rowCenter(qubit) - 1, transform: `scaleX(${x})` }} />)}
    <span className={`cb-playhead${className}`} data-cursor={cursor}
      style={{ height: numQubits * ROW + 6, transform: `translateX(${x - 1}px)` }} />
  </div>;
}
