import { expect, test } from '@playwright/test';
import { validateCircuit } from '../../src/playground/model/circuit';
import { PRESETS } from '../../src/playground/model/presets';
import type { Preset } from '../../src/playground/model/presets';
import { normSquared, runCircuit, runPrefixes, zeroState } from '../../src/playground/sim/simulator';
import type { Circuit, QuantumState } from '../../src/playground/types';

const TOLERANCE = 1e-12;
const r = Math.SQRT1_2;

function circuitOf(id: Preset['id']): Circuit {
  const preset = PRESETS.find(item => item.id === id);
  if (!preset) throw new Error(`missing preset ${id}`);
  return preset.circuit;
}

// compares every amplitude directly, with no phase alignment.
function expectState(state: QuantumState, expected: readonly (readonly [number, number])[]) {
  expect(state.real.length).toBe(expected.length);
  expected.forEach(([re, im], index) => {
    expect(Math.abs(state.real[index] - re), `real ${index}`).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(state.imag[index] - im), `imag ${index}`).toBeLessThanOrEqual(TOLERANCE);
  });
}

function basisState(numQubits: number, index: number): QuantumState {
  const state = zeroState(numQubits);
  state.real[0] = 0;
  state.real[index] = 1;
  return state;
}

test('presets are valid, distinct and labelled', () => {
  expect(PRESETS.map(item => item.id)).toEqual(['bell', 'ghz', 'interference', 'w', 'fourier']);
  expect(new Set(PRESETS.map(item => item.name)).size).toBe(PRESETS.length);
  for (const preset of PRESETS) {
    expect(validateCircuit(preset.circuit)).toEqual(preset.circuit);
    expect(preset.description).not.toMatch(/[\u2013\u2014]/);
  }
});

test('every prefix of every preset stays normalized', () => {
  for (const preset of PRESETS) {
    for (const state of runPrefixes(preset.circuit)) {
      expect(Math.abs(normSquared(state) - 1)).toBeLessThanOrEqual(TOLERANCE);
    }
  }
});

test('bell is (|00⟩ + |11⟩)/√2', () => {
  expectState(runCircuit(circuitOf('bell')), [[r, 0], [0, 0], [0, 0], [r, 0]]);
});

test('ghz is (|000⟩ + |111⟩)/√2', () => {
  expectState(runCircuit(circuitOf('ghz')),
    Array.from({ length: 8 }, (_, k) => [k === 0 || k === 7 ? r : 0, 0] as const));
});

test('interference is cos(π/6)|0⟩ − i sin(π/6)|1⟩, with even odds before the last h', () => {
  const states = runPrefixes(circuitOf('interference'));
  expectState(states[1], [[r, 0], [r, 0]]);
  // e^{∓iπ/6}/√2
  const re = r * Math.sqrt(3) / 2;
  expectState(states[2], [[re, -r / 2], [re, r / 2]]);
  expectState(states[3], [[Math.sqrt(3) / 2, 0], [0, -0.5]]);
});

test('w is (|001⟩ + |010⟩ + |100⟩)/√3', () => {
  const w = 1 / Math.sqrt(3);
  expectState(runCircuit(circuitOf('w')),
    Array.from({ length: 8 }, (_, k) => [[1, 2, 4].includes(k) ? w : 0, 0] as const));
});

// e^{2πixk/8}/√8 with the constant e^{-i5π/16} documented beside the circuit.
const fourierColumn = (x: number) => Array.from({ length: 8 }, (_, k) => {
  const phase = 2 * Math.PI * ((x * k) % 8) / 8 - 5 * Math.PI / 16;
  return [Math.cos(phase) / Math.sqrt(8), Math.sin(phase) / Math.sqrt(8)] as const;
});

test('fourier preset transforms |001⟩', () => {
  expectState(runCircuit(circuitOf('fourier')), fourierColumn(1));
});

test('fourier gates after the input x match the transform on every basis state', () => {
  const { numQubits, operations } = circuitOf('fourier');
  expect(operations[0]).toEqual({ name: 'X', target: 0, control: null, angle: null });
  const transform = { numQubits, operations: operations.slice(1) };
  for (let x = 0; x < 8; x += 1) expectState(runCircuit(transform, basisState(3, x)), fourierColumn(x));
});
