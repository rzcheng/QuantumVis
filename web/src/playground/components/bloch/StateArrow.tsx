import type { BlochVector } from '../../types';
import { blochLength } from '../../sim/bloch';
import { arrowHead, project } from './projection';
import type { Rotation } from './projection';
import { ZERO_LENGTH } from './readout';

interface ArrowProps {
  vector: BlochVector;
  rotation: Rotation;
  radius: number;
}

const HEAD_RATIO = 0.36;

// pixels, before the depth cue.
export function headLength(radius: number): number {
  return Math.max(11, Math.min(18, radius * 0.15));
}

// tip to the equatorial plane, then back to the centre.
export function DropLine({ vector, rotation, radius }: ArrowProps) {
  const tip = project(rotation, vector);
  const foot = project(rotation, { x: vector.x, y: vector.y, z: 0 });
  const flat = Math.hypot(vector.x, vector.y);
  if (Math.abs(vector.z) < 0.02 || flat < 0.02) return null;
  const [fx, fy] = [foot.x * radius, -foot.y * radius];
  return <g className="bs-drop">
    <path d={`M${tip.x * radius},${-tip.y * radius}L${fx},${fy}L0,0`} />
    <circle cx={fx} cy={fy} r="2" />
  </g>;
}

export function StateArrow({ vector, rotation, radius }: ArrowProps) {
  const length = blochLength(vector);
  if (length < ZERO_LENGTH) {
    return <g className="bs-zero"><circle r="8" /><circle className="bs-zero-dot" r="3.5" /></g>;
  }
  const tip = project(rotation, vector);
  // nearer tips are drawn larger, heavier and brighter.
  const near = (tip.depth + 1) / 2;
  const size = Math.min(1, length / 0.4) * (0.85 + 0.3 * near) * (headLength(radius) / radius);
  const head = arrowHead(rotation, vector, size, HEAD_RATIO * size);
  const degrees = -head.angle * 180 / Math.PI;
  const [bx, by] = [head.base[0] * radius, -head.base[1] * radius];
  const cone = head.tangents && `M${tip.x * radius},${-tip.y * radius}${head.tangents
    .map(([x, y]) => `L${x * radius},${-y * radius}`).join('')}Z`;
  const base = <ellipse className={head.baseVisible ? 'bs-base' : 'bs-cone'} cx={bx} cy={by}
    rx={head.minor * radius} ry={head.major * radius} transform={`rotate(${degrees} ${bx} ${by})`} />;
  const shaft = <line className="bs-shaft" x1="0" y1="0" x2={bx} y2={by} strokeWidth={1.8 + 1.2 * near} />;
  return <g className="bs-arrow" style={{ opacity: 0.68 + 0.32 * Math.min(1, near * 1.6) }}>
    {!head.baseVisible && shaft}
    {cone && <path className="bs-cone" d={cone} />}
    {base}
    {head.baseVisible && shaft}
    {!head.tangents && !head.baseVisible && <circle className="bs-apex" cx={tip.x * radius} cy={-tip.y * radius} r="1.6" />}
    <circle className="bs-origin" r="2.5" />
  </g>;
}
