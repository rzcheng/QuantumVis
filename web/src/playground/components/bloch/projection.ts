import type { BlochVector } from '../../types';

// camera direction in radians. azimuth turns from +x toward +y, elevation rises toward +z.
export interface BlochView {
  readonly azimuth: number;
  readonly elevation: number;
}

// screen x points right, screen y points up, depth points at the viewer. |0⟩ is up in the default view.
export interface Projected {
  readonly x: number;
  readonly y: number;
  readonly depth: number;
}

// rows are the screen right, screen up and toward-viewer directions in sphere coordinates.
export type Rotation = readonly [BlochVector, BlochVector, BlochVector];

export const DEFAULT_VIEW: BlochView = { azimuth: Math.PI / 6, elevation: Math.PI / 9 };

const X: BlochVector = { x: 1, y: 0, z: 0 };
const Y: BlochVector = { x: 0, y: 1, z: 0 };
const Z: BlochVector = { x: 0, y: 0, z: 1 };

export function rotationOf({ azimuth, elevation }: BlochView): Rotation {
  const [ca, sa, ce, se] = [Math.cos(azimuth), Math.sin(azimuth), Math.cos(elevation), Math.sin(elevation)];
  return [
    { x: -sa, y: ca, z: 0 },
    { x: -se * ca, y: -se * sa, z: ce },
    { x: ce * ca, y: ce * sa, z: se },
  ];
}

const dot = (a: BlochVector, b: BlochVector) => a.x * b.x + a.y * b.y + a.z * b.z;

// orthographic: rotate into the camera frame and keep depth for front/back decisions.
export function project(rotation: Rotation, v: BlochVector): Projected {
  return { x: dot(rotation[0], v), y: dot(rotation[1], v), depth: dot(rotation[2], v) };
}

// moves the near side of the sphere by (right, up) radians on screen; stops at the poles.
export function orbit(view: BlochView, right: number, up: number): BlochView {
  const turn = 2 * Math.PI;
  const azimuth = (view.azimuth - right) % turn;
  return {
    azimuth: azimuth < 0 ? azimuth + turn : azimuth,
    elevation: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, view.elevation - up)),
  };
}

export type Point = readonly [number, number];
// start point followed by two cubic segments, as [control, control, end].
export interface HalfCircle {
  readonly start: Point;
  readonly curves: readonly (readonly [Point, Point, Point])[];
}

export interface SplitCircle {
  readonly front: HalfCircle;
  readonly back: HalfCircle;
}

const KAPPA = (4 / 3) * (Math.SQRT2 - 1);

function halfCircle(u: Projected, v: Projected, from: number): HalfCircle {
  const at = (t: number, tangent: number): Point => [
    (Math.cos(t) - tangent * Math.sin(t)) * u.x + (Math.sin(t) + tangent * Math.cos(t)) * v.x,
    (Math.cos(t) - tangent * Math.sin(t)) * u.y + (Math.sin(t) + tangent * Math.cos(t)) * v.y,
  ];
  const quarter = Math.PI / 2;
  return {
    start: at(from, 0),
    curves: [from, from + quarter].map(t => [at(t, KAPPA), at(t + quarter, -KAPPA), at(t + quarter, 0)] as const),
  };
}

// a great circle through orthonormal a and b, cut where its depth changes sign.
export function splitGreatCircle(rotation: Rotation, a: BlochVector, b: BlochVector): SplitCircle {
  const u = project(rotation, a);
  const v = project(rotation, b);
  const nearest = Math.atan2(v.depth, u.depth);
  return {
    front: halfCircle(u, v, nearest - Math.PI / 2),
    back: halfCircle(u, v, nearest + Math.PI / 2),
  };
}

export const GREAT_CIRCLES = [
  { id: 'equator', a: X, b: Y },
  { id: 'xz', a: X, b: Z },
  { id: 'yz', a: Y, b: Z },
] as const;

export const AXIS_ENDS: readonly { readonly label: string; readonly vector: BlochVector }[] = [
  { label: '|0⟩', vector: Z },
  { label: '|1⟩', vector: { x: 0, y: 0, z: -1 } },
  { label: '|+⟩', vector: X },
  { label: '|−⟩', vector: { x: -1, y: 0, z: 0 } },
  { label: '|+i⟩', vector: Y },
  { label: '|−i⟩', vector: { x: 0, y: -1, z: 0 } },
];

export interface PlacedLabel {
  readonly label: string;
  // pixels from the sphere centre, y up; the middle of the text.
  readonly x: number;
  readonly y: number;
  readonly front: boolean;
}

export const LABEL_WIDTH = 32;
export const LABEL_HEIGHT = 18;
// space around the ball that fits every label box in every view.
export const LABEL_MARGIN = 33;
const LABEL_GAP = 16;

function separate(a: { x: number; y: number }, b: { x: number; y: number }, width: number, height: number) {
  return { x: width - Math.abs(a.x - b.x), y: height - Math.abs(a.y - b.y) };
}

// each label starts just outside its axis end, then overlapping boxes are pushed apart.
export function placeLabels(rotation: Rotation, radius: number, scale = 1): PlacedLabel[] {
  const [width, height, gap] = [LABEL_WIDTH * scale, LABEL_HEIGHT * scale, LABEL_GAP * scale];
  const labels = AXIS_ENDS.map(({ label, vector }) => {
    const p = project(rotation, vector);
    const length = Math.hypot(p.x, p.y);
    const front = p.depth >= 0;
    // an axis seen end-on has no outward direction: near label below, far label above.
    const [dx, dy] = length > 1e-6 ? [p.x / length, p.y / length] : [0, front ? -1 : 1];
    return { label, front, x: p.x * radius + dx * gap, y: p.y * radius + dy * gap };
  });
  for (let pass = 0; pass < 60; pass += 1) {
    let moved = false;
    for (let i = 0; i < labels.length; i += 1) {
      for (let j = i + 1; j < labels.length; j += 1) {
        const [a, b] = [labels[i], labels[j]];
        const { x: overlapX, y: overlapY } = separate(a, b, width, height);
        if (overlapX <= 1e-6 || overlapY <= 1e-6) continue;
        moved = true;
        if (overlapY <= overlapX) {
          const tie = a.front ? -1 : 1;
          const push = (overlapY / 2) * (Math.abs(a.y - b.y) > 1e-6 ? Math.sign(a.y - b.y) : tie);
          a.y += push;
          b.y -= push;
        } else {
          const push = (overlapX / 2) * Math.sign(a.x - b.x);
          a.x += push;
          b.x -= push;
        }
      }
    }
    if (!moved) break;
  }
  return labels;
}

// moves a label crossed by the arrow by the shortest way clear: sideways, or out past the tip.
export function clearArrow(labels: readonly PlacedLabel[], tipX: number, tipY: number, halfWidth: number, scale = 1): readonly PlacedLabel[] {
  const length = Math.hypot(tipX, tipY);
  if (length < 1) return labels;
  const [ux, uy] = [tipX / length, tipY / length];
  const [width, height] = [LABEL_WIDTH * scale, LABEL_HEIGHT * scale];
  // half extents of the label box along and across the arrow.
  const halfAlong = (width * Math.abs(ux) + height * Math.abs(uy)) / 2;
  const halfAcross = (width * Math.abs(uy) + height * Math.abs(ux)) / 2;
  return labels.map(label => {
    const along = label.x * ux + label.y * uy;
    const across = label.y * ux - label.x * uy;
    const ahead = length + halfAlong - along;
    const beside = halfWidth + halfAcross - Math.abs(across);
    if (ahead <= 0 || beside <= 0 || along + halfAlong <= 0) return label;
    const side = across < 0 ? -1 : 1;
    const shifted = (amount: number): PlacedLabel => ({ ...label, x: label.x - uy * amount, y: label.y + ux * amount });
    const free = (moved: PlacedLabel) => labels.every(other => {
      if (other === label) return true;
      const overlap = separate(moved, other, width, height);
      return overlap.x <= 0 || overlap.y <= 0;
    });
    const outward = { ...label, x: label.x + ux * ahead, y: label.y + uy * ahead };
    const near = shifted(side * beside);
    const far = shifted(-side * (halfWidth + halfAcross + Math.abs(across)));
    const moves = ahead < beside ? [outward, near, far] : [near, far, outward];
    return moves.find(free) ?? label;
  });
}

export interface ArrowHead {
  // centre of the cone's base circle.
  readonly base: Point;
  // projected base ellipse; `major` lies across the arrow.
  readonly major: number;
  readonly minor: number;
  // screen angle of the arrow, counterclockwise from right.
  readonly angle: number;
  // where the silhouette meets the base; null when the tip is inside the base ellipse.
  readonly tangents: readonly [Point, Point] | null;
  readonly baseVisible: boolean;
}

// silhouette of a cone with its apex at the tip of `v`. sizes are fractions of the sphere radius.
export function arrowHead(rotation: Rotation, v: BlochVector, height: number, width: number): ArrowHead {
  const length = Math.hypot(v.x, v.y, v.z);
  const d = project(rotation, { x: v.x / length, y: v.y / length, z: v.z / length });
  const flat = Math.hypot(d.x, d.y);
  const [ux, uy] = flat > 1e-9 ? [d.x / flat, d.y / flat] : [1, 0];
  const base: Point = [d.x * (length - height), d.y * (length - height)];
  const minor = width * Math.abs(d.depth);
  const reach = height * flat;
  let tangents: readonly [Point, Point] | null = null;
  if (reach > minor) {
    const cos = minor / reach;
    const along = minor * cos;
    const across = width * Math.sqrt(1 - cos * cos);
    tangents = [
      [base[0] + ux * along - uy * across, base[1] + uy * along + ux * across],
      [base[0] + ux * along + uy * across, base[1] + uy * along - ux * across],
    ];
  }
  return { base, major: width, minor, angle: Math.atan2(uy, ux), tangents, baseVisible: d.depth < 0 };
}
