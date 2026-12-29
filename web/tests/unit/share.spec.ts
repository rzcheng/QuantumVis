import { expect, test } from '@playwright/test';
import {
  MAX_ENCODED_LENGTH,
  buildShareUrl,
  decodeCircuit,
  encodeCircuit,
  parseShareUrl,
} from '../../src/playground/model/share';
import {
  CONTROLLED_GATES,
  MAX_OPERATIONS,
  MAX_QUBITS,
  ROTATION_GATES,
  SINGLE_GATES,
} from '../../src/playground/types';
import type { Circuit, GateOp } from '../../src/playground/types';

const SITE = 'https://rzcheng.github.io/QuantumVis/';

// frozen. links with this text are already in the wild: never edit it to make a change pass.
const GOLDEN = '1.3.H0_X1_Y2_Z0_S1_T2_RX0~-0.5_RY1~1e-300_RZ2~1.5707963267948966_CX0-1_CZ2-0';
const GOLDEN_CIRCUIT: Circuit = {
  numQubits: 3,
  operations: [
    op('H', 0),
    op('X', 1),
    op('Y', 2),
    op('Z', 0),
    op('S', 1),
    op('T', 2),
    op('RX', 0, { angle: -0.5 }),
    op('RY', 1, { angle: 1e-300 }),
    op('RZ', 2, { angle: Math.PI / 2 }),
    op('CX', 1, { control: 0 }),
    op('CZ', 0, { control: 2 }),
  ],
};

function op(
  name: GateOp['name'],
  target: number,
  extra: { control?: number; angle?: number } = {},
): GateOp {
  return { name, target, control: extra.control ?? null, angle: extra.angle ?? null };
}

function rotation(angle: number): Circuit {
  return { numQubits: 1, operations: [op('RZ', 0, { angle })] };
}

// mulberry32
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const SPECIAL_ANGLES = [
  0, -0, 1e-300, -1e-300, 5e-324, -Number.MAX_VALUE, Number.MAX_VALUE, 2.2250738585072014e-308,
  1e21, -1.5e21, 1e20, 123456789012345680000, 1e-6, 1e-7, 0.1 + 0.2, -1.2345678901234567e-6,
  Math.PI, -Math.PI / 3,
];

// half special values, half uniform over all finite bit patterns.
function randomAngle(next: () => number): number {
  if (next() < 0.5) return SPECIAL_ANGLES[Math.floor(next() * SPECIAL_ANGLES.length)];
  const view = new DataView(new ArrayBuffer(8));
  do {
    view.setUint32(0, next() * 2 ** 32);
    view.setUint32(4, next() * 2 ** 32);
  } while (!Number.isFinite(view.getFloat64(0)));
  return view.getFloat64(0);
}

function randomCircuit(next: () => number): Circuit {
  const pick = (n: number) => Math.floor(next() * n);
  const numQubits = 1 + pick(MAX_QUBITS);
  const names = [...SINGLE_GATES, ...(numQubits > 1 ? CONTROLLED_GATES : [])];
  const operations = Array.from({ length: pick(MAX_OPERATIONS + 1) }, () => {
    const name = names[pick(names.length)];
    const target = pick(numQubits);
    if (name === 'CX' || name === 'CZ') {
      return op(name, target, { control: (target + 1 + pick(numQubits - 1)) % numQubits });
    }
    const rotates = (ROTATION_GATES as readonly string[]).includes(name);
    return op(name, target, rotates ? { angle: randomAngle(next) } : {});
  });
  return { numQubits, operations };
}

function bits(angle: number | null): string | null {
  if (angle === null) return null;
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, angle);
  return view.getBigUint64(0).toString(16);
}

function expectBitExact(actual: Circuit, expected: Circuit) {
  const exact = (c: Circuit) => ({
    numQubits: c.numQubits,
    operations: c.operations.map((o) => ({ ...o, angle: bits(o.angle) })),
  });
  expect(exact(actual)).toEqual(exact(expected));
}

function messageOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return (error as Error).message;
  }
  throw new Error('expected a rejection');
}

test('frozen v1 text decodes and encodes unchanged', () => {
  expectBitExact(decodeCircuit(GOLDEN), GOLDEN_CIRCUIT);
  expect(encodeCircuit(GOLDEN_CIRCUIT)).toBe(GOLDEN);
  expect(encodeCircuit({ numQubits: 2, operations: [] })).toBe('1.2.');
  expectBitExact(decodeCircuit('1.2.'), { numQubits: 2, operations: [] });
});

test('seeded random circuits survive encoding and url handling bit for bit', () => {
  const next = random(20260914);
  for (let i = 0; i < 300; i += 1) {
    const circuit = randomCircuit(next);
    const text = encodeCircuit(circuit);
    expect(text.length).toBeLessThanOrEqual(MAX_ENCODED_LENGTH);
    expect(encodeURIComponent(text)).toBe(text);
    expect(new URLSearchParams(`c=${text}`).get('c')).toBe(text);
    expect(new URLSearchParams(new URLSearchParams({ c: text }).toString()).get('c')).toBe(text);
    expectBitExact(decodeCircuit(text), circuit);
    expectBitExact(parseShareUrl(buildShareUrl(SITE, circuit))!.circuit, circuit);
  }
});

test('every special angle is bit exact', () => {
  for (const angle of SPECIAL_ANGLES) {
    expect(bits(decodeCircuit(encodeCircuit(rotation(angle))).operations[0].angle)).toBe(bits(angle));
  }
  expect(encodeCircuit(rotation(-0))).toBe('1.1.RZ0~-0');
  expect(encodeCircuit(rotation(1e21))).toBe('1.1.RZ0~1e21');
  expect(encodeCircuit(rotation(-1.5e300))).toBe('1.1.RZ0~-1.5e300');
});

test('the length cap is exactly the longest encodable circuit', () => {
  const operations = Array.from({ length: MAX_OPERATIONS }, () =>
    op('RX', MAX_QUBITS - 1, { angle: -1.2345678901234567e-6 }),
  );
  const text = encodeCircuit({ numQubits: MAX_QUBITS, operations });
  expect(text).toHaveLength(MAX_ENCODED_LENGTH);
  expect(decodeCircuit(text).operations).toHaveLength(MAX_OPERATIONS);
  expect(() => decodeCircuit(`${text}0`)).toThrow(/too long/);
});

const MALFORMED: Record<string, string[]> = {
  'missing fields': ['', '1', '1.2', 'H0', '.', '..'],
  'unknown version': ['0.1.H0', '2.1.H0', '01.1.H0', '11.1.H0', 'v1.1.H0', '.1.H0'],
  'bad qubit count': ['1..H0', '1.0.', '1.7.', '1.99.', '1.01.', '1.-1.', '1.1e0.', '1. 2.', '1.999999.'],
  'unknown gate': ['1.2.h0', '1.2.Q0', '1.2.CNOT0-1', '1.2.SDG0', '1.2.CY0-1', '1.2.0', '1.2.constructor'],
  'bad qubit': ['1.2.H', '1.2.H2', '1.2.H-1', '1.2.H00', '1.2.H01', '1.2.H0.5', '1.2.CX0-2', '1.2.CX2-0'],
  'bad control': ['1.2.CX0', '1.2.CX0-0', '1.2.CX-1', '1.2.CX0-', '1.2.CX0-1-0', '1.2.H0-1', '1.1.CX0-1'],
  'missing or extra angle': ['1.2.RX0', '1.2.RX0~', '1.2.H0~1', '1.2.CX0-1~1', '1.2.RX0~1~2'],
  'bad angle': [
    'NaN', 'Infinity', '-Infinity', '+1', '1e+21', '1e 21', '--1', '.5', '5.', '01', '1E5', '1e',
    '1e1.5', '0x10', '1n', '1,5', 'pi', '1e309', '-1e999', '٣',
  ].map((angle) => `1.2.RX0~${angle}`),
  'bad separators': ['1.2._', '1.2._H0', '1.2.H0_', '1.2.H0__H1', '1.2.H0,H1', '1.2.H0.H1'],
  'surrounding text': [' 1.2.H0', '1.2.H0 ', '1.2.H0\n', '1.2.H0\nH1', '1.2.H0%5FH1', '1.2.H0\0'],
  'too many operations': [`1.1.${Array(MAX_OPERATIONS + 1).fill('X0').join('_')}`],
};

for (const [kind, inputs] of Object.entries(MALFORMED)) {
  test(`rejects ${kind}`, () => {
    for (const input of inputs) {
      expect(messageOf(() => decodeCircuit(input)), JSON.stringify(input)).toMatch(/^[A-Z].+\.$/);
    }
  });
}

test('errors locate the operation and never echo large input', () => {
  expect(messageOf(() => decodeCircuit('1.2.H0_H1_BAD'))).toContain('Operation 3');
  const junk = 'zq'.repeat(1500);
  for (const input of [
    junk, `${junk}.1.H0`, `1.${junk}.H0`, `1.1.${junk}`, `1.1.H${'9'.repeat(3000)}`,
    `1.1.RX0~${'9'.repeat(3000)}`, `1.1.RX0~${'9'.repeat(3000)}x`, junk.repeat(1000),
  ]) {
    const message = messageOf(() => decodeCircuit(input));
    expect(message.length).toBeLessThan(120);
    expect(message).not.toMatch(/zqzq|9999/);
  }
});

test('encoding refuses circuits that a link could not load', () => {
  expect(() => encodeCircuit(rotation(NaN))).toThrow();
  expect(() => encodeCircuit({ numQubits: MAX_QUBITS + 1, operations: [] })).toThrow();
  expect(() => encodeCircuit({ numQubits: 1, operations: [op('H', 1)] })).toThrow();
});

test('share urls keep the base path and other parameters, and clear the hash', () => {
  const url = buildShareUrl(`${SITE}?a=1%2F2&flag&c=old&step=9&b=x+y%7E#lessons`, GOLDEN_CIRCUIT, 2);
  expect(url).toBe(`${SITE}?a=1%2F2&flag&b=x+y%7E&c=${GOLDEN}&step=2`);
  expect(buildShareUrl(`${SITE}?c=old&step=9#x`, GOLDEN_CIRCUIT)).toBe(`${SITE}?c=${GOLDEN}`);
  expect(buildShareUrl('http://127.0.0.1:5173/QuantumVis/index.html', GOLDEN_CIRCUIT, 0)).toBe(
    `http://127.0.0.1:5173/QuantumVis/index.html?c=${GOLDEN}&step=0`,
  );
  // rebuilding from its own output is stable.
  expect(buildShareUrl(url, GOLDEN_CIRCUIT, 2)).toBe(url);
});

test('steps are clamped to the circuit and default to the end', () => {
  const last = GOLDEN_CIRCUIT.operations.length;
  const stepOf = (query: string) => parseShareUrl(`${SITE}?c=${GOLDEN}${query}`)!.step;
  expect(stepOf('')).toBe(last);
  expect(stepOf('&step=0')).toBe(0);
  expect(stepOf('&step=4')).toBe(4);
  expect(stepOf(`&step=${last + 1}`)).toBe(last);
  expect(stepOf('&step=-3')).toBe(0);
  expect(stepOf('&step=-0')).toBe(0);
  expect(stepOf(`&step=${'9'.repeat(400)}`)).toBe(last);

  expect(buildShareUrl(SITE, GOLDEN_CIRCUIT, 99)).toContain(`&step=${last}`);
  expect(buildShareUrl(SITE, GOLDEN_CIRCUIT, -1)).toContain('&step=0');
  expect(() => buildShareUrl(SITE, GOLDEN_CIRCUIT, 1.5)).toThrow(/whole number/);
  expect(() => buildShareUrl(SITE, GOLDEN_CIRCUIT, NaN)).toThrow(/whole number/);
});

test('urls without a circuit give null, malformed ones throw', () => {
  expect(parseShareUrl(SITE)).toBeNull();
  expect(parseShareUrl(`${SITE}?step=2&other=c#c=1`)).toBeNull();
  for (const query of ['c=', 'c', 'c=junk', `c=${GOLDEN}&c=${GOLDEN}`, `c=${GOLDEN}&step=1&step=2`]) {
    expect(() => parseShareUrl(`${SITE}?${query}`), query).toThrow();
  }
  for (const step of ['', 'abc', '1.5', '1e1', '%201', '0x1']) {
    expect(() => parseShareUrl(`${SITE}?c=${GOLDEN}&step=${step}`), step).toThrow(/whole number/);
  }
});

test('links escaped by another program still open', () => {
  const { circuit } = parseShareUrl(`${SITE}?${new URLSearchParams({ c: GOLDEN })}`)!;
  expectBitExact(circuit, GOLDEN_CIRCUIT);
});
