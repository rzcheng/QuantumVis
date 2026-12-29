import { expect, test } from '@playwright/test';
import { describeChange } from '../../src/playground/model/changes';
import { insertGate, moveGate, removeGate, replaceGate, setNumQubits } from '../../src/playground/model/circuit';
import { PRESETS } from '../../src/playground/model/presets';
import { decodeCircuit } from '../../src/playground/model/share';
import type { GateOp } from '../../src/playground/types';

const start = decodeCircuit('1.3.H0_CX0-1_RZ2~0.5_X0');
const gate = (name: GateOp['name'], target: number, angle: number | null = null): GateOp =>
  ({ name, target, control: null, angle });

test('each kind of edit is described from its two circuits', () => {
  const cases = [
    [insertGate(start, 4, gate('Y', 1)), 'Y on q1 added as step 5'],
    [insertGate(start, 0, gate('H', 0)), 'H on q0 added as step 2'],
    [removeGate(start, 1), 'CX q0 → q1 removed from step 2'],
    [replaceGate(start, 2, gate('RZ', 2, Math.PI)), 'step 3 changed from RZ(0.5000) on q2 to RZ(π) on q2'],
    [moveGate(start, 0, 4), 'H on q0 moved from step 1 to step 4'],
    [moveGate(start, 3, 0), 'X on q0 moved from step 4 to step 1'],
    [moveGate(start, 3, 1, gate('X', 2)), 'X on q2 moved from step 4 to step 2'],
    [moveGate(start, 0, 3, gate('H', 1)), 'H on q1 moved from step 1 to step 3'],
    [setNumQubits(start, 5), 'number of qubits changed from 3 to 5'],
    [setNumQubits(start, 2), 'number of qubits changed from 3 to 2, 1 gate removed'],
    [{ numQubits: 3, operations: [] }, '4 gates cleared'],
    [start, ''],
  ] as const;
  for (const [after, text] of cases) expect(describeChange(start, after)).toBe(text);
});

test('loading another circuit is not mistaken for a resize', () => {
  const [bell, ghz] = PRESETS.map(preset => preset.circuit);
  expect(describeChange(bell, ghz)).toBe('circuit replaced with 3 qubits and 3 gates');
  expect(describeChange(start, decodeCircuit('1.3.X0_X1_X2_Y0'))).toBe('circuit replaced with 3 qubits and 4 gates');
  expect(describeChange({ numQubits: 1, operations: [] }, decodeCircuit('1.1.H0_H0')))
    .toBe('circuit replaced with 1 qubit and 2 gates');
});
