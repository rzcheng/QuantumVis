import { expect, test } from '@playwright/test';
import { formatPhase, phaseColor, phaseOf } from '../../src/playground/components/phaseColor';

const SAMPLES = 64;
const samples = Array.from({ length: SAMPLES }, (_, index) => (index * 2 * Math.PI) / SAMPLES);

function parse(color: string): [number, number, number] {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(color);
  if (!match) throw new Error(`unexpected colour ${color}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function oklab(color: string): [number, number, number] {
  const [lightness, chroma, hue] = parse(color);
  const angle = (hue * Math.PI) / 180;
  return [lightness, chroma * Math.cos(angle), chroma * Math.sin(angle)];
}

// björn ottosson's oklab to linear srgb matrices; no clamping, so gamut errors stay visible.
function linearRgb(color: string): [number, number, number] {
  const [L, a, b] = oklab(color);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function hexToLinear(hex: string): [number, number, number] {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

const luminance = ([r, g, b]: readonly [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function distance(first: string, second: string): number {
  const p = oklab(first);
  const q = oklab(second);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

test('phase colour is periodic in 2π', () => {
  for (const phase of samples) {
    for (const turns of [-2, -1, 1, 3]) {
      const [l, c, h] = parse(phaseColor(phase + turns * 2 * Math.PI));
      const [l0, c0, h0] = parse(phaseColor(phase));
      expect([l, c]).toEqual([l0, c0]);
      // hue is rounded to 0.01 degrees
      const gap = Math.abs(h - h0);
      expect(Math.min(gap, 360 - gap)).toBeLessThan(0.011);
    }
  }
  expect(phaseColor(2 * Math.PI)).toBe(phaseColor(0));
  expect(phaseColor(-Math.PI)).toBe(phaseColor(Math.PI));
});

test('quarter turns are clearly different colours', () => {
  const quarters = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map(phaseColor);
  for (let i = 0; i < 4; i += 1) {
    for (let j = i + 1; j < 4; j += 1) expect(distance(quarters[i], quarters[j])).toBeGreaterThan(0.15);
  }
});

test('the cycle has even steps and constant lightness', () => {
  for (const [index, phase] of samples.entries()) {
    const next = samples[(index + 1) % SAMPLES];
    expect(distance(phaseColor(phase), phaseColor(next))).toBeCloseTo(2 * 0.11 * Math.sin(Math.PI / SAMPLES), 4);
    expect(parse(phaseColor(phase))[0]).toBeGreaterThanOrEqual(0.72);
  }
});

test('every sample is inside srgb and has 3:1 contrast on the surface', () => {
  const surface = luminance(hexToLinear('#1b2023'));
  for (const phase of samples) {
    const rgb = linearRgb(phaseColor(phase));
    for (const channel of rgb) {
      expect(channel).toBeGreaterThanOrEqual(0);
      expect(channel).toBeLessThanOrEqual(1);
    }
    expect((luminance(rgb) + 0.05) / (surface + 0.05)).toBeGreaterThanOrEqual(3);
  }
});

test('phase is undefined only below 1e-12 magnitude', () => {
  expect(phaseOf(0, 0)).toBeNull();
  expect(phaseOf(9e-13, 0)).toBeNull();
  expect(phaseOf(0, 2e-12)).toBeCloseTo(Math.PI / 2, 12);
  expect(phaseOf(-1, 0)).toBe(Math.PI);
});

test('phase text uses π units with a single form for 0 and π', () => {
  expect(formatPhase(Math.PI / 4)).toBe('0.2500π');
  expect(formatPhase(-Math.PI / 2)).toBe('−0.5000π');
  expect(formatPhase(-1e-9)).toBe('0.0000π');
  expect(formatPhase(-Math.PI)).toBe('1.0000π');
  expect(formatPhase(Math.PI)).toBe('1.0000π');
});
