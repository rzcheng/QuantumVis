import type { GateOp } from '../../types';
import { GateSymbol } from './GateSymbol';
import { COLUMN, ROW, columnLeft, gateSpan } from './geometry';

// marks the column and wires the gate would take.
export function Placeholder({ op, column, numQubits }: { op: GateOp; column: number; numQubits: number }) {
  const { top } = gateSpan(op);
  return <div className="cb-placeholder" aria-hidden="true" data-column={column} data-qubit={op.target}>
    <span className="cb-column-band" style={{ left: columnLeft(column), width: COLUMN, height: numQubits * ROW }} />
    <span className="cb-row-band" style={{ top: op.target * ROW, height: ROW }} />
    <span className="cb-landing" style={{ left: columnLeft(column), top: top * ROW }}><GateSymbol op={op} /></span>
  </div>;
}
