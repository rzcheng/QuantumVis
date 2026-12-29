import { memo, useMemo } from 'react';
import type { BlochVector } from '../../types';
import { AXIS_ENDS, GREAT_CIRCLES, clearArrow, placeLabels, project, splitGreatCircle } from './projection';
import type { HalfCircle, LabelSize, Point, Rotation } from './projection';

const ARROW_CLEARANCE = 6;

interface FrameProps {
  rotation: Rotation;
  radius: number;
}

const at = ([x, y]: Point, radius: number) => `${(x * radius).toFixed(2)},${(-y * radius).toFixed(2)}`;

function arcPath({ start, curves }: HalfCircle, radius: number): string {
  return `M${at(start, radius)}${curves.map(curve => `C${curve.map(point => at(point, radius)).join(' ')}`).join('')}`;
}

function useCircles(rotation: Rotation, radius: number) {
  return useMemo(() => GREAT_CIRCLES.map(({ id, a, b }) => {
    const { front, back } = splitGreatCircle(rotation, a, b);
    return { id, front: arcPath(front, radius), back: arcPath(back, radius) };
  }), [rotation, radius]);
}

function AxisHalves({ rotation, radius, front }: FrameProps & { front: boolean }) {
  return AXIS_ENDS.map(({ label, vector }) => {
    const p = project(rotation, vector);
    if (p.depth >= 0 !== front) return null;
    return <line key={label} className={`bs-axis ${front ? 'bs-near' : 'bs-far'}`}
      x1="0" y1="0" x2={p.x * radius} y2={-p.y * radius} />;
  });
}

export const FrameBack = memo(function FrameBack({ rotation, radius }: FrameProps) {
  const circles = useCircles(rotation, radius);
  const equator = circles[0];
  return <g>
    <circle className="bs-ball" r={radius} />
    <path className="bs-plane" d={`${equator.front}${equator.back.replace(/^M/, 'L')}Z`} />
    {circles.map(({ id, back }) => <path key={id} className={`bs-arc bs-far bs-${id}`} d={back} />)}
    <AxisHalves rotation={rotation} radius={radius} front={false} />
  </g>;
});

export const FrameFront = memo(function FrameFront({ rotation, radius }: FrameProps) {
  const circles = useCircles(rotation, radius);
  return <g>
    <AxisHalves rotation={rotation} radius={radius} front />
    {circles.map(({ id, front }) => <path key={id} className={`bs-arc bs-near bs-${id}`} d={front} />)}
    <circle className="bs-outline" r={radius} />
  </g>;
});

export function FrameLabels({ rotation, radius, size, vector }: FrameProps & { size: LabelSize; vector: BlochVector }) {
  const labels = useMemo(() => placeLabels(rotation, radius, size), [rotation, radius, size]);
  const tip = project(rotation, vector);
  return <g style={{ fontSize: `${size.fontSize}px` }}>
    {clearArrow(labels, tip.x * radius, tip.y * radius, ARROW_CLEARANCE, radius).map(({ label, x, y, front }) => <text key={label}
      className={`bs-label ${front ? '' : 'bs-label-far'}`} x={x.toFixed(2)} y={(-y).toFixed(2)} dy="0.35em" textAnchor="middle">{label}</text>)}
  </g>;
}
