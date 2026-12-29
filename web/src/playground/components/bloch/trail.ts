import type { BlochVector } from '../../types';

export interface TrailPoint extends BlochVector {
  readonly time: number;
}

// tweened frames arrive close together and move a little; anything else is a jump.
export const MAX_FRAME_GAP = 200;
export const MAX_FRAME_CHORD = 0.6;
export const TRAIL_AGE = 700;
const MAX_POINTS = 96;

export function extendTrail(trail: readonly TrailPoint[], point: TrailPoint): readonly TrailPoint[] {
  const last = trail.at(-1);
  if (!last) return [point];
  const chord = Math.hypot(point.x - last.x, point.y - last.y, point.z - last.z);
  if (chord < 1e-9) return trail;
  if (chord > MAX_FRAME_CHORD || point.time - last.time > MAX_FRAME_GAP) return [point];
  return [...trail, point].filter(old => point.time - old.time <= TRAIL_AGE).slice(-MAX_POINTS);
}

// oldest first. neighbours share a point so the bands join up.
export function trailBands(trail: readonly TrailPoint[], bands: number): readonly (readonly TrailPoint[])[] {
  const segments = trail.length - 1;
  if (segments < 1) return [];
  const count = Math.min(bands, segments);
  return Array.from({ length: count }, (_, band) => trail.slice(
    Math.floor((band * segments) / count),
    Math.floor(((band + 1) * segments) / count) + 1,
  ));
}
