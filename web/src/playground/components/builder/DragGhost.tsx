import { createPortal } from 'react-dom';
import type { GateOp } from '../../types';
import { GateSymbol } from './GateSymbol';
import { COLUMN, ROW } from './geometry';
import type { GatePart, Point } from './geometry';

// only the end being held follows the pointer; the board shows where the whole gate would land.
export function DragGhost({ op, part, point, removing, inside }: {
  op: GateOp; part: GatePart; point: Point; removing: boolean; inside: boolean;
}) {
  return createPortal(<div className={`cb-ghost${removing ? ' cb-ghost-remove' : ''}${inside ? '' : ' cb-ghost-outside'}`} aria-hidden="true"
    style={{ width: COLUMN, height: ROW, transform: `translate(${point.x - COLUMN / 2}px, ${point.y - ROW / 2}px)` }}>
    {part === 'control'
      ? <svg className="cb-symbol" width={COLUMN} height={ROW}>
        <circle className="cb-dot" cx={COLUMN / 2} cy={ROW / 2} r="7" />
      </svg>
      : <GateSymbol op={{ ...op, control: null }} />}
    {removing && <span className="cb-ghost-note">Release to remove</span>}
  </div>, document.body);
}
