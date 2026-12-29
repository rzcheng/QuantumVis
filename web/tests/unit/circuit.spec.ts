import { expect, test } from '@playwright/test';
import {
  affectedByResize,
  circuitsEqual,
  createGate,
  decimalAngle,
  formatAngle,
  formatDegrees,
  gateLabel,
  insertGate,
  isControlled,
  isRotation,
  moveGate,
  parseAngle,
  removeGate,
  replaceGate,
  setNumQubits,
  validateCircuit,
  validateGate,
} from '../../src/playground/model/circuit';
import {
  CONTROLLED_GATES,
  MAX_OPERATIONS,
  MAX_QUBITS,
  ROTATION_GATES,
  SINGLE_GATES,
} from '../../src/playground/types';
import type { Circuit, GateName, GateOp } from '../../src/playground/types';

function gate(
  name: GateName,
  target: number,
  extra: { control?: number; angle?: number } = {},
): GateOp {
  return { name, target, control: extra.control ?? null, angle: extra.angle ?? null };
}

const H0 = gate('H', 0);
const X1 = gate('X', 1);
const RZ2 = gate('RZ', 2, { angle: 0.5 });
const CX01 = gate('CX', 1, { control: 0 });
const base: Circuit = { numQubits: 3, operations: [H0, X1, RZ2, CX01] };

function names(circuit: Circuit): string {
  return circuit.operations.map((op) => op.name).join(' ');
}

test.describe('gate validation', () => {
  test('classifies every gate name', () => {
    const all = [...SINGLE_GATES, ...CONTROLLED_GATES];
    expect(all.filter(isRotation)).toEqual([...ROTATION_GATES]);
    expect(all.filter(isControlled)).toEqual([...CONTROLLED_GATES]);
  });

  test('normalizes to exactly four fields in a fresh object', () => {
    const input = { name: 'H', target: 0, note: 'dropped' };
    const result = validateGate(input, 1);
    expect(result).toStrictEqual({ name: 'H', target: 0, control: null, angle: null });
    const complete = { ...H0 };
    expect(validateGate(complete, 1)).not.toBe(complete);
    expect(Object.is(validateGate({ name: 'H', target: -0 }, 1).target, 0)).toBe(true);
  });

  test('accepts the python CNOT alias', () => {
    expect(validateGate({ name: 'CNOT', target: 1, control: 0 }, 2)).toStrictEqual(CX01);
  });

  test('keeps finite angles bit-exact', () => {
    for (const angle of [0, -0, 1e-300, -7.25, Math.PI / 3, 1e300]) {
      const result = validateGate({ name: 'RX', target: 0, angle }, 1).angle;
      expect(Object.is(result, angle)).toBe(true);
    }
  });

  const rejected: readonly (readonly [string, unknown, RegExp])[] = [
    ['null', null, /must be a gate/],
    ['array', [], /must be a gate/],
    ['string', 'H', /must be a gate/],
    ['missing name', { target: 0 }, /name must be a string/],
    ['lowercase name', { name: 'h', target: 0 }, /unsupported gate: "h"/],
    ['inherited key as name', { name: 'constructor', target: 0 }, /unsupported gate/],
    ['unavailable gate', { name: 'CCX', target: 0 }, /unsupported gate/],
    ['missing target', { name: 'H' }, /target must be an integer/],
    ['boolean target', { name: 'H', target: false }, /target must be an integer/],
    ['string target', { name: 'H', target: '0' }, /target must be an integer/],
    ['fractional target', { name: 'H', target: 0.5 }, /target must be an integer/],
    ['nan target', { name: 'H', target: NaN }, /target must be an integer/],
    ['infinite target', { name: 'H', target: Infinity }, /target must be an integer/],
    ['negative target', { name: 'H', target: -1 }, /target must be at least 0/],
    ['target too large', { name: 'H', target: 2 }, /target qubit is outside/],
    ['missing control', { name: 'CX', target: 0 }, /CX requires a control/],
    ['boolean control', { name: 'CX', target: 0, control: true }, /control must be an integer/],
    ['negative control', { name: 'CZ', target: 0, control: -1 }, /control must be at least 0/],
    ['control too large', { name: 'CZ', target: 0, control: 2 }, /control qubit is outside/],
    ['same control', { name: 'CZ', target: 1, control: 1 }, /must be distinct/],
    ['stray control', { name: 'H', target: 0, control: 1 }, /H does not accept a control/],
    ['stray zero control', { name: 'RX', target: 1, control: 0, angle: 1 }, /not accept a control/],
    ['missing angle', { name: 'RX', target: 0 }, /RX requires an angle/],
    ['boolean angle', { name: 'RY', target: 0, angle: true }, /angle must be a real number/],
    ['string angle', { name: 'RY', target: 0, angle: '1' }, /angle must be a real number/],
    ['nan angle', { name: 'RZ', target: 0, angle: NaN }, /angle must be finite/],
    ['infinite angle', { name: 'RZ', target: 0, angle: -Infinity }, /angle must be finite/],
    ['stray angle', { name: 'H', target: 0, angle: 1 }, /H does not accept an angle/],
    ['stray zero angle', { name: 'CX', target: 1, control: 0, angle: 0 }, /not accept an angle/],
  ];
  for (const [label, value, message] of rejected) {
    test(`rejects ${label}`, () => {
      expect(() => validateGate(value, 2)).toThrow(message);
    });
  }
});

test.describe('circuit validation', () => {
  test('returns an equal but separate circuit', () => {
    const result = validateCircuit(base);
    expect(result).toStrictEqual(base);
    expect(result).not.toBe(base);
    expect(result.operations).not.toBe(base.operations);
    expect(result.operations[0]).not.toBe(base.operations[0]);
  });

  test('enforces both editor limits at the boundary', () => {
    const filled = (count: number) => ({ numQubits: 1, operations: Array(count).fill(H0) });
    expect(validateCircuit(filled(MAX_OPERATIONS)).operations).toHaveLength(MAX_OPERATIONS);
    expect(() => validateCircuit(filled(MAX_OPERATIONS + 1))).toThrow(/at most 128 operations/);
    expect(validateCircuit({ numQubits: MAX_QUBITS, operations: [] }).numQubits).toBe(MAX_QUBITS);
    expect(() => validateCircuit({ numQubits: MAX_QUBITS + 1, operations: [] })).toThrow(/at most 6/);
  });

  test('rejects malformed containers and qubit counts', () => {
    for (const value of [null, undefined, 3, 'circuit', []]) {
      expect(() => validateCircuit(value)).toThrow(/circuit must be an object/);
    }
    for (const numQubits of [undefined, true, '2', 1.5, NaN]) {
      expect(() => validateCircuit({ numQubits, operations: [] })).toThrow(/must be an integer/);
    }
    expect(() => validateCircuit({ numQubits: 0, operations: [] })).toThrow(/at least 1/);
    expect(() => validateCircuit({ numQubits: 1, operations: { length: 0 } })).toThrow(/a list/);
  });

  test('names the failing operation, including holes in the list', () => {
    const outside = { numQubits: 1, operations: [H0, X1] };
    expect(() => validateCircuit(outside)).toThrow('operation 2: target qubit is outside the circuit');
    const sparse: unknown[] = [H0];
    sparse[2] = H0;
    expect(() => validateCircuit({ numQubits: 1, operations: sparse })).toThrow(/operation 2/);
  });
});

test.describe('creating gates', () => {
  test('every gate is valid on every wire and width', () => {
    for (const name of [...SINGLE_GATES, ...CONTROLLED_GATES]) {
      for (let n = isControlled(name) ? 2 : 1; n <= MAX_QUBITS; n++) {
        for (let target = 0; target < n; target++) {
          const op = createGate(name, target, n);
          expect(op.target).toBe(target);
          expect(op.angle).toBe(isRotation(name) ? Math.PI / 2 : null);
          if (isControlled(name)) expect(Math.abs(op.control! - target)).toBe(1);
          else expect(op.control).toBeNull();
        }
      }
    }
  });

  test('refuses impossible placements', () => {
    expect(() => createGate('CX', 0, 1)).toThrow(/needs a second qubit/);
    expect(() => createGate('H', 2, 2)).toThrow(/outside the circuit/);
    expect(() => createGate('H', -1, 2)).toThrow(/at least 0/);
  });
});

test.describe('editing', () => {
  test('inserts at every gap without touching the input', () => {
    const before = structuredClone(base);
    const Y0 = gate('Y', 0);
    expect(names(insertGate(base, 0, Y0))).toBe('Y H X RZ CX');
    expect(names(insertGate(base, 2, Y0))).toBe('H X Y RZ CX');
    expect(names(insertGate(base, 4, Y0))).toBe('H X RZ CX Y');
    expect(base).toStrictEqual(before);
  });

  test('refuses bad insertions', () => {
    for (const index of [-1, 5, 0.5, NaN]) {
      expect(() => insertGate(base, index, H0)).toThrow(/insertion position/);
    }
    expect(() => insertGate(base, 0, gate('H', 3))).toThrow(/outside the circuit/);
    const full: Circuit = { numQubits: 1, operations: Array<GateOp>(MAX_OPERATIONS).fill(H0) };
    expect(() => insertGate(full, 0, H0)).toThrow(/at most 128/);
    // moving stays possible when the circuit is full
    expect(moveGate(full, 0, MAX_OPERATIONS).operations).toHaveLength(MAX_OPERATIONS);
  });

  test('removes and replaces one operation', () => {
    expect(names(removeGate(base, 0))).toBe('X RZ CX');
    expect(names(removeGate(base, 3))).toBe('H X RZ');
    expect(names(replaceGate(base, 1, gate('Z', 2)))).toBe('H Z RZ CX');
    expect(replaceGate(base, 1, { ...X1 })).toBe(base);
    expect(() => replaceGate(base, 1, gate('CX', 1))).toThrow(/requires a control/);
    for (const index of [-1, 4, 1.5]) {
      expect(() => removeGate(base, index)).toThrow(/operation index/);
      expect(() => replaceGate(base, index, H0)).toThrow(/operation index/);
      expect(() => moveGate(base, index, 0)).toThrow(/operation index/);
    }
  });

  test('moves to a gap in the original list', () => {
    expect(names(moveGate(base, 0, 2))).toBe('X H RZ CX');
    expect(names(moveGate(base, 0, 4))).toBe('X RZ CX H');
    expect(names(moveGate(base, 3, 0))).toBe('CX H X RZ');
    expect(names(moveGate(base, 2, 1))).toBe('H RZ X CX');
    expect(names(moveGate(base, 1, 3))).toBe('H RZ X CX');
  });

  test('both gaps beside a gate leave it in place', () => {
    for (let from = 0; from < base.operations.length; from++) {
      expect(moveGate(base, from, from)).toBe(base);
      expect(moveGate(base, from, from + 1)).toBe(base);
    }
  });

  test('every move agrees with inserting a marker in the original list', () => {
    const ops = [0, 1, 2, 3, 4].map((target) => gate('H', target));
    const circuit: Circuit = { numQubits: 5, operations: ops };
    for (let from = 0; from < ops.length; from++) {
      for (let to = 0; to <= ops.length; to++) {
        const marked: (GateOp | null)[] = [...ops];
        marked[from] = null;
        marked.splice(to, 0, ops[from]);
        const expected = marked.filter((op) => op !== null);
        expect(moveGate(circuit, from, to).operations).toEqual(expected);
      }
    }
  });

  test('a replacement applies even when the position does not change', () => {
    const moved = gate('H', 2);
    for (const to of [1, 2]) {
      expect(moveGate(base, 1, to, moved).operations).toEqual([H0, moved, RZ2, CX01]);
      expect(moveGate(base, 1, to, { ...X1 })).toBe(base);
    }
    expect(moveGate(base, 0, 4, moved).operations).toEqual([X1, RZ2, CX01, moved]);
    expect(() => moveGate(base, 0, 4, gate('H', 3))).toThrow(/outside the circuit/);
    for (const to of [-1, 5, 0.5]) expect(() => moveGate(base, 0, to)).toThrow(/insertion position/);
  });

  test('shrinking drops operations on removed qubits, controls included', () => {
    const circuit: Circuit = { ...base, operations: [...base.operations, gate('CZ', 0, { control: 2 })] };
    expect(affectedByResize(circuit, 2)).toBe(2);
    expect(setNumQubits(circuit, 2)).toStrictEqual({ numQubits: 2, operations: [H0, X1, CX01] });
    expect(affectedByResize(circuit, 1)).toBe(4);
    expect(setNumQubits(circuit, 1).operations).toEqual([H0]);
    expect(affectedByResize(circuit, 6)).toBe(0);
    expect(setNumQubits(circuit, 6)).toStrictEqual({ ...circuit, numQubits: 6 });
    expect(setNumQubits(circuit, 3)).toBe(circuit);
    for (const n of [0, 7, 1.5]) {
      expect(() => setNumQubits(circuit, n)).toThrow(/number of qubits/);
      expect(() => affectedByResize(circuit, n)).toThrow(/number of qubits/);
    }
  });

  test('equality compares every field', () => {
    expect(circuitsEqual(base, structuredClone(base))).toBe(true);
    expect(circuitsEqual(base, { ...base, numQubits: 4 })).toBe(false);
    expect(circuitsEqual(base, removeGate(base, 3))).toBe(false);
    for (const [index, op] of [
      [0, gate('Z', 0)],
      [0, gate('H', 1)],
      [2, gate('RZ', 2, { angle: 0.5 + 2 ** -52 })],
      [3, gate('CX', 1, { control: 2 })],
    ] as const) {
      expect(circuitsEqual(base, replaceGate(base, index, op))).toBe(false);
    }
  });
});

test.describe('labels and angles', () => {
  test('labels read naturally', () => {
    expect(gateLabel(H0)).toBe('H on q0');
    expect(gateLabel(gate('RZ', 1, { angle: Math.PI / 2 }))).toBe('RZ(π/2) on q1');
    expect(gateLabel(CX01)).toBe('CX q0 → q1');
    expect(gateLabel(gate('CZ', 1, { control: 0 }))).toBe('CZ q0, q1');
  });

  test('formats fractions and falls back to four decimals', () => {
    const cases: readonly (readonly [number, string])[] = [
      [0, '0'],
      [-0, '0'],
      [Math.PI, 'π'],
      [-Math.PI, '−π'],
      [2 * Math.PI, '2π'],
      [Math.PI / 2, 'π/2'],
      [(-3 * Math.PI) / 4, '−3π/4'],
      [(5 * Math.PI) / 16, '5π/16'],
      [0.1 + 0.2, '0.3000'],
      [-1.23456, '−1.2346'],
      [-1e-6, '0.0000'],
      [3.1416, '3.1416'],
      [Math.PI / 2 + 1e-9, '1.5708'],
    ];
    for (const [angle, text] of cases) expect(formatAngle(angle)).toBe(text);
  });

  test('very large angles are written compactly and stay finite', () => {
    const cases: readonly (readonly [number, string, string | null])[] = [
      [1e6, '1000000.0000', '5.7296e7°'],
      [-9999999.5, '−9999999.5000', '−5.7296e8°'],
      [1e7, '1e7', '5.7296e8°'],
      [-1e20, '−1e20', '−5.7296e21°'],
      [1.23456e20, '1.2346e20', '7.0735e21°'],
      [1e306, '1e306', '5.7296e307°'],
      [1e307, '1e307', null],
      [Number.MAX_VALUE, '1.7977e308', null],
    ];
    for (const [angle, radians, degrees] of cases) {
      expect(formatAngle(angle)).toBe(radians);
      expect(decimalAngle(angle)).toBe(radians);
      expect(formatDegrees(angle)).toBe(degrees);
    }
    expect(parseAngle('1.2346e20')).toBe(1.2346e20);
  });

  test('degrees and plain radians next to the angle field', () => {
    expect([Math.PI / 2, -Math.PI, 0.7, 0, -1e-6].map(formatDegrees)).toEqual(['90°', '−180°', '40.1°', '0°', '0°']);
    expect([Math.PI / 2, -Math.PI, 0, -1e-6].map(decimalAngle)).toEqual(['1.5708', '−3.1416', '0.0000', '0.0000']);
  });

  test('common fractions survive format then parse', () => {
    for (const denominator of [1, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32]) {
      for (let numerator = -4 * denominator; numerator <= 4 * denominator; numerator++) {
        const text = formatAngle((numerator * Math.PI) / denominator);
        const parsed = parseAngle(text);
        expect(parsed, text).not.toBeNull();
        expect(Math.abs(parsed! - (numerator * Math.PI) / denominator)).toBeLessThan(1e-14);
        expect(formatAngle(parsed!)).toBe(text);
      }
    }
    for (const numerator of [1, 3, 5, 7]) {
      for (const denominator of [2, 4, 8, 16]) {
        const angle = (numerator * Math.PI) / denominator;
        expect(parseAngle(formatAngle(angle))).toBe(angle);
      }
    }
  });

  test('parses the accepted spellings', () => {
    const cases: readonly (readonly [string, number])[] = [
      ['pi/2', Math.PI / 2],
      ['PI', Math.PI],
      ['+π', Math.PI],
      ['-3π/4', (-3 * Math.PI) / 4],
      ['−3π/4', (-3 * Math.PI) / 4],
      ['2*pi', 2 * Math.PI],
      [' 3 * pi / 4 ', (3 * Math.PI) / 4],
      ['0.5pi', Math.PI / 2],
      ['0.25', 0.25],
      ['.5', 0.5],
      ['-1.', -1],
      ['1/4', 0.25],
      ['1e-3', 0.001],
      ['0', 0],
      ['-0', 0],
    ];
    for (const [text, value] of cases) expect(parseAngle(text), text).toBe(value);
  });

  test('returns null for anything else', () => {
    const cases = [
      '', ' ', '-', '--1', 'pi pi', 'pipi', '1 2', 'pi2', 'pi/0', '0/0', '1/', '/2', '1/2/3', '1,5',
      'NaN', 'Infinity', '1e999', '0x10', '1+1', '(pi)', 'pi/-2', 'alert(1)', '1e', '.', '1'.repeat(65),
    ];
    for (const text of cases) expect(parseAngle(text), text).toBeNull();
  });
});
