import { useEffect, useLayoutEffect, useState } from 'react';
import { project } from './projection';
import type { Rotation } from './projection';
import { extendTrail, trailBands } from './trail';
import type { TrailPoint } from './trail';

const BANDS = 8;
const IDLE_DELAY = 160;

export function TipTrail({ x, y, z, rotation, radius }: {
  x: number; y: number; z: number; rotation: Rotation; radius: number;
}) {
  const [trail, setTrail] = useState<readonly TrailPoint[]>([]);
  const [idle, setIdle] = useState(false);

  useLayoutEffect(() => {
    const point = { x, y, z, time: performance.now() };
    setTrail(current => extendTrail(current, point));
    setIdle(false);
  }, [x, y, z]);

  useEffect(() => {
    const timer = window.setTimeout(() => setIdle(true), IDLE_DELAY);
    return () => window.clearTimeout(timer);
  }, [x, y, z]);

  const bands = trailBands(trail, BANDS);
  return <g className={`bs-trail ${idle ? 'bs-trail-idle' : ''}`}>
    {bands.map((band, index) => <polyline key={index} strokeOpacity={(0.75 * (index + 1)) / bands.length}
      points={band.map(point => {
        const p = project(rotation, point);
        return `${(p.x * radius).toFixed(2)},${(-p.y * radius).toFixed(2)}`;
      }).join(' ')} />)}
  </g>;
}
