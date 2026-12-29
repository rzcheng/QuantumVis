import { expect, test } from '@playwright/test';
import {
  AXIS_ENDS, COMPACT_LABELS, DEFAULT_VIEW, FULL_LABELS, GREAT_CIRCLES, LABEL_HEIGHT, LABEL_MARGIN, LABEL_WIDTH,
  arrowHead, clearArrow, orbit, placeLabels, project, rotationOf, splitGreatCircle,
} from '../../src/playground/components/bloch/projection';
import type { BlochView, HalfCircle, PlacedLabel, Point, Projected } from '../../src/playground/components/bloch/projection';
import { describeVector, explainLengths, formatComponent, formatLength, isEntangled } from '../../src/playground/components/bloch/readout';
import { MAX_FRAME_CHORD, MAX_FRAME_GAP, TRAIL_AGE, extendTrail, trailBands } from '../../src/playground/components/bloch/trail';
import { blochVectors } from '../../src/playground/sim/bloch';
import { runCircuit } from '../../src/playground/sim/simulator';
import type { GateName, GateOp } from '../../src/playground/types';
import type { TrailPoint } from '../../src/playground/components/bloch/trail';

const X = { x: 1, y: 0, z: 0 };
const Y = { x: 0, y: 1, z: 0 };
const Z = { x: 0, y: 0, z: 1 };

const VIEWS: BlochView[] = [];
for (let azimuth = 0; azimuth < 360; azimuth += 5) {
  for (let elevation = -90; elevation <= 90; elevation += 5) {
    VIEWS.push({ azimuth: (azimuth * Math.PI) / 180, elevation: (elevation * Math.PI) / 180 });
  }
}

// screen right × screen up = toward the viewer, so depth completes a right-handed frame.
function cross(a: Projected, b: Projected): Projected {
  return {
    x: a.y * b.depth - a.depth * b.y,
    y: a.depth * b.x - a.x * b.depth,
    depth: a.x * b.y - a.y * b.x,
  };
}

test('projected axes satisfy x cross y = z in every view', () => {
  let worst = 0;
  for (const view of VIEWS) {
    const rotation = rotationOf(view);
    const z = project(rotation, Z);
    const product = cross(project(rotation, X), project(rotation, Y));
    worst = Math.max(worst, Math.abs(product.x - z.x), Math.abs(product.y - z.y), Math.abs(product.depth - z.depth));
  }
  expect(worst).toBeLessThan(1e-12);
});

test('from above |0⟩, |+i⟩ is a quarter turn counterclockwise from |+⟩', () => {
  const rotation = rotationOf({ azimuth: -Math.PI / 2, elevation: Math.PI / 2 });
  const [x, y, z] = [X, Y, Z].map(axis => project(rotation, axis));
  expect(x.x).toBeCloseTo(1, 12);
  expect(y.y).toBeCloseTo(1, 12);
  expect(z.depth).toBeCloseTo(1, 12);
});

test('default view has |0⟩ up, |+⟩ near on the left and |+i⟩ near on the right', () => {
  const rotation = rotationOf(DEFAULT_VIEW);
  const [x, y, z] = [X, Y, Z].map(axis => project(rotation, axis));
  expect(z.y).toBeGreaterThan(0.9);
  expect(x.x).toBeLessThan(0);
  expect(x.depth).toBeGreaterThan(0);
  expect(y.x).toBeGreaterThan(0);
  expect(y.depth).toBeGreaterThan(0);
});

test('orbiting carries the near side with the pointer and stops at the poles', () => {
  const near = rotationOf(DEFAULT_VIEW)[2];
  const right = project(rotationOf(orbit(DEFAULT_VIEW, 0.1, 0)), near);
  expect(right.x).toBeGreaterThan(0);
  const up = project(rotationOf(orbit(DEFAULT_VIEW, 0, 0.1)), near);
  expect(up.y).toBeCloseTo(Math.sin(0.1), 12);
  expect(orbit(DEFAULT_VIEW, 0, 9).elevation).toBe(-Math.PI / 2);
  expect(orbit(DEFAULT_VIEW, 0, -9).elevation).toBe(Math.PI / 2);
  const wrapped = orbit(DEFAULT_VIEW, 20, 0).azimuth;
  expect(wrapped).toBeGreaterThanOrEqual(0);
  expect(wrapped).toBeLessThan(2 * Math.PI);
});

function sample({ start, curves }: HalfCircle): Point[] {
  let from = start;
  return curves.flatMap(([c1, c2, end]) => {
    const points = [0, 0.25, 0.5, 0.75, 1].map((t): Point => {
      const mix = (axis: 0 | 1) => (1 - t) ** 3 * from[axis] + 3 * (1 - t) ** 2 * t * c1[axis]
        + 3 * (1 - t) * t ** 2 * c2[axis] + t ** 3 * end[axis];
      return [mix(0), mix(1)];
    });
    from = end;
    return points;
  });
}

test('great circles split into the near and far halves', () => {
  let radialError = 0;
  let shallowest = Infinity;
  for (const view of VIEWS) {
    const rotation = rotationOf(view);
    for (const { a, b } of GREAT_CIRCLES) {
      const [u, v] = [project(rotation, a), project(rotation, b)];
      const normal = u.x * v.y - u.y * v.x;
      if (Math.abs(normal) < 0.05) continue; // edge-on: the screen point does not determine depth
      const split = splitGreatCircle(rotation, a, b);
      for (const [half, sign] of [[split.front, 1], [split.back, -1]] as const) {
        for (const [x, y] of sample(half)) {
          // recover the angle on the circle from the screen point, then its depth
          const cos = (x * v.y - y * v.x) / normal;
          const sin = (u.x * y - u.y * x) / normal;
          radialError = Math.max(radialError, Math.abs(Math.hypot(cos, sin) - 1));
          shallowest = Math.min(shallowest, sign * (cos * u.depth + sin * v.depth));
        }
      }
    }
  }
  expect(radialError).toBeLessThan(3e-4);
  expect(shallowest).toBeGreaterThan(-1e-9);
});

test('axis labels never overlap and stay inside the drawing', () => {
  const names = AXIS_ENDS.map(end => end.label);
  const overlaps: string[] = [];
  let [reachX, reachY] = [0, 0];
  for (const radius of [50, 58, 110, 150]) {
    for (const view of VIEWS) {
      const labels = placeLabels(rotationOf(view), radius);
      if (labels.some((label, i) => label.label !== names[i])) throw new Error('labels must keep axis order');
      labels.forEach((a, i) => {
        reachX = Math.max(reachX, Math.abs(a.x) + LABEL_WIDTH / 2 - radius);
        reachY = Math.max(reachY, Math.abs(a.y) + LABEL_HEIGHT / 2 - radius);
        for (const b of labels.slice(i + 1)) {
          if (Math.abs(a.x - b.x) >= LABEL_WIDTH - 0.5 || Math.abs(a.y - b.y) >= LABEL_HEIGHT - 0.5) continue;
          overlaps.push(`${a.label} and ${b.label} at ${JSON.stringify(view)} radius ${radius}`);
        }
      });
    }
  }
  expect(overlaps).toEqual([]);
  expect(reachX).toBeLessThanOrEqual(LABEL_MARGIN);
  expect(reachY).toBeLessThanOrEqual(LABEL_MARGIN);
});

// distance from the ball's centre to the nearest and farthest point of a label box.
function boxReach({ x, y, width, height }: PlacedLabel): readonly [number, number] {
  const nearest = Math.hypot(Math.max(0, Math.abs(x) - width / 2), Math.max(0, Math.abs(y) - height / 2));
  return [nearest, Math.hypot(Math.abs(x) + width / 2, Math.abs(y) + height / 2)];
}

for (const [name, size, radii] of [
  ['full', FULL_LABELS, [70, 90, 110, 150]], ['compact', COMPACT_LABELS, [40, 50, 58, 76]],
] as const) {
  test(`${name} axis labels sit wholly inside or outside the ball, with or without an arrow`, () => {
    const problems: string[] = [];
    let reach = 0;
    const check = (labels: readonly PlacedLabel[], radius: number, where: string) => labels.forEach((a, i) => {
      const [nearest, farthest] = boxReach(a);
      // the text is drawn with a 2 px halo, which must not cut the outline.
      if (nearest < radius + 3.5 && farthest > radius - 2) problems.push(`${a.label} crosses ${where}`);
      reach = Math.max(reach, Math.abs(a.x) + a.width / 2 - radius, Math.abs(a.y) + a.height / 2 - radius);
      for (const b of labels.slice(i + 1)) {
        if (Math.abs(a.x - b.x) < (a.width + b.width) / 2 - 0.5 && Math.abs(a.y - b.y) < (a.height + b.height) / 2 - 0.5) {
          problems.push(`${a.label} on ${b.label} ${where}`);
        }
      }
    });
    for (const radius of radii) {
      for (const view of VIEWS) check(placeLabels(rotationOf(view), radius, size), radius, `${radius} ${JSON.stringify(view)}`);
      const rotation = rotationOf(DEFAULT_VIEW);
      for (const { label, vector } of AXIS_ENDS) {
        const tip = project(rotation, vector);
        check(clearArrow(placeLabels(rotation, radius, size), tip.x * radius, tip.y * radius, 6, radius), radius, `${radius} arrow at ${label}`);
      }
    }
    expect(problems).toEqual([]);
    expect(reach).toBeLessThanOrEqual(size.margin);
  });
}

test('labels keep clear of the state arrow', () => {
  const crossed: string[] = [];
  let checked = 0;
  for (const view of [DEFAULT_VIEW, { azimuth: 1.2, elevation: 0.6 }, { azimuth: 4, elevation: -0.2 }]) {
    const rotation = rotationOf(view);
    for (let turn = 0; turn < 360; turn += 4) {
      for (const reach of [0.5, 1]) {
        const angle = (turn * Math.PI) / 180;
        const [tx, ty] = [Math.cos(angle) * reach * 120, Math.sin(angle) * reach * 120];
        const labels = clearArrow(placeLabels(rotation, 120), tx, ty, 6, 120);
        labels.forEach((label, i) => {
          checked += 1;
          for (let t = 0; t <= 1; t += 0.02) {
            if (Math.abs(label.x - tx * t) < LABEL_WIDTH / 2 && Math.abs(label.y - ty * t) < LABEL_HEIGHT / 2) {
              crossed.push(`${label.label} crossed at ${turn}`);
              break;
            }
          }
          for (const other of labels.slice(i + 1)) {
            const apart = Math.abs(label.x - other.x) >= LABEL_WIDTH - 0.5 || Math.abs(label.y - other.y) >= LABEL_HEIGHT - 0.5;
            if (!apart) crossed.push(`${label.label} on ${other.label} at ${turn}`);
          }
        });
      }
    }
  }
  expect(checked).toBe(3 * 90 * 2 * 6);
  expect(crossed).toEqual([]);
});

test('arrow head is a triangle side-on and a disc end-on', () => {
  const side = arrowHead(rotationOf({ azimuth: 0, elevation: 0 }), Z, 0.2, 0.1);
  expect(side.minor).toBeCloseTo(0, 12);
  expect(side.base[1]).toBeCloseTo(0.8, 12);
  expect(side.tangents?.map(([x]) => x).sort((a, b) => a - b)).toEqual([expect.closeTo(-0.1, 12), expect.closeTo(0.1, 12)]);
  const toward = arrowHead(rotationOf({ azimuth: 0, elevation: 0 }), X, 0.2, 0.1);
  expect(toward.tangents).toBeNull();
  expect(toward.baseVisible).toBe(false);
  expect(toward.minor).toBeCloseTo(0.1, 12);
  expect(arrowHead(rotationOf({ azimuth: 0, elevation: 0 }), { x: -1, y: 0, z: 0 }, 0.2, 0.1).baseVisible).toBe(true);
});

test('readout is signed, never shows negative zero, and does not round entanglement away', () => {
  expect(formatComponent(-0.70710678)).toBe('−0.707');
  expect(formatComponent(-1e-17)).toBe('0.000');
  const nearly = { x: 0, y: 0, z: 0.99998 };
  expect(formatLength(nearly)).toBe('>0.999');
  expect(isEntangled(nearly)).toBe(true);
  expect(isEntangled({ x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2 })).toBe(false);
  expect(describeVector('q0', X)).toBe('Bloch sphere for q0: x 1.000, y 0.000, z 0.000, length 1.000');
});

test('a weakly entangled pair is not called separable, and rounding is not called entanglement', () => {
  const gate = (name: GateName, target: number, angle: number | null = null, control: number | null = null): GateOp => (
    { name, target, control, angle });
  for (const angle of [4e-5, 4e-6]) {
    const vectors = blochVectors(runCircuit({ numQubits: 2, operations: [gate('RY', 0, angle), gate('CX', 1, null, 0)] }));
    expect(vectors.map(isEntangled)).toEqual([true, true]);
    expect(formatLength(vectors[0])).toBe('>0.999');
    expect(explainLengths(vectors)).toBe('Shorter than 1: q0 and q1 are each entangled with the rest.');
  }
  // cx twice undoes itself, so 128 gates end in a product state up to rounding.
  const operations = Array.from({ length: 32 }, (_, k) => [
    gate('RX', k % 6, 0.3 + k), gate('RZ', (k + 1) % 6, 1.7 * k), gate('CX', k % 6, null, (k + 1) % 6), gate('CX', k % 6, null, (k + 1) % 6),
  ]).flat();
  expect(blochVectors(runCircuit({ numQubits: 6, operations })).map(isEntangled)).toEqual(Array(6).fill(false));
});

test('explanation names the entangled qubits', () => {
  const zero = { x: 0, y: 0, z: 0 };
  expect(explainLengths([Z])).toBe('Length 1: a single qubit always sits on the surface.');
  expect(explainLengths([Z, X])).toBe('Every length is 1: no qubit is entangled.');
  expect(explainLengths([zero, zero])).toBe('Shorter than 1: q0 and q1 are each entangled with the rest.');
  expect(explainLengths([zero, Z, zero])).toBe('Shorter than 1: q0 and q2 are each entangled with the rest.');
  expect(explainLengths([zero, zero, zero])).toBe('Shorter than 1: every qubit is entangled with the rest.');
});

test('trail follows small frames and clears on a jump or a pause', () => {
  const at = (angle: number, time: number): TrailPoint => ({ x: Math.sin(angle), y: 0, z: Math.cos(angle), time });
  let trail: readonly TrailPoint[] = [];
  for (let frame = 0; frame < 20; frame += 1) trail = extendTrail(trail, at(frame * 0.05, frame * 16));
  expect(trail).toHaveLength(20);
  expect(extendTrail(trail, at(19 * 0.05, 400))).toBe(trail);
  expect(extendTrail(trail, at(19 * 0.05 + 2 * MAX_FRAME_CHORD, 320))).toHaveLength(1);
  expect(extendTrail(trail, at(1, 19 * 16 + MAX_FRAME_GAP + 1))).toHaveLength(1);
  for (let frame = 20; frame < 80; frame += 1) trail = extendTrail(trail, at(frame * 0.05, frame * 16));
  expect(trail.at(-1)!.time - trail[0].time).toBeLessThanOrEqual(TRAIL_AGE);
  const bands = trailBands(trail, 8);
  expect(bands).toHaveLength(8);
  bands.slice(1).forEach((band, index) => expect(band[0]).toBe(bands[index].at(-1)));
  expect(trailBands(trail.slice(0, 1), 8)).toEqual([]);
});
