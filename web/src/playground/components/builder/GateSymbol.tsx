import { formatAngle } from '../../model/circuit';
import type { GateOp } from '../../types';
import { COLUMN, ROW, gateSpan } from './geometry';

const TILE = 40;

function shortAngle(angle: number): string {
  const text = formatAngle(angle);
  if (text.length <= 5) return text;
  return angle.toFixed(Math.abs(angle) < 10 ? 2 : Math.abs(angle) < 100 ? 1 : 0).replace('-', '−');
}

function Tile({ op, y }: { op: GateOp; y: number }) {
  const x = COLUMN / 2;
  if (op.name === 'CX') return <>
    <circle className="cb-tile" cx={x} cy={y} r="18" />
    <path className="cb-stroke" d={`M${x - 10},${y}h20M${x},${y - 10}v20`} />
  </>;
  const name = op.name === 'CZ' ? 'Z' : op.name;
  return <>
    <rect className="cb-tile" x={x - TILE / 2} y={y - TILE / 2} width={TILE} height={TILE} rx="4" />
    {op.angle === null
      ? <text className="cb-name" x={x} y={y + 5.5} textAnchor="middle">{name}</text>
      : <>
        <text className="cb-name cb-name-small" x={x} y={y - 1.5} textAnchor="middle">{name}</text>
        <text className="cb-angle" x={x} y={y + 12.5} textAnchor="middle">{shortAngle(op.angle)}</text>
      </>}
  </>;
}

// one gate drawn across the wires it touches, top wire first.
export function GateSymbol({ op }: { op: GateOp }) {
  const { top, rows } = gateSpan(op);
  const x = COLUMN / 2;
  const target = (op.target - top) * ROW + ROW / 2;
  const control = op.control === null ? null : (op.control - top) * ROW + ROW / 2;
  return <svg className="cb-symbol" width={COLUMN} height={rows * ROW} viewBox={`0 0 ${COLUMN} ${rows * ROW}`}
    aria-hidden="true" focusable="false">
    {control !== null && <>
      <line className="cb-stroke" x1={x} x2={x} y1={control} y2={target} />
      <circle className="cb-dot" cx={x} cy={control} r="5.5" />
    </>}
    <Tile op={op} y={target} />
  </svg>;
}
