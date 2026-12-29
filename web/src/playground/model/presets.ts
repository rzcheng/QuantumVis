// ready-made circuits for the toolbar menu; every gate comes from the shared gate set.
import type { Circuit, ControlledGateName, GateOp, SingleGateName } from '../types';

export interface Preset {
  readonly id: 'bell' | 'ghz' | 'interference' | 'w' | 'fourier';
  readonly name: string;
  readonly description: string;
  readonly circuit: Circuit;
}

const { PI } = Math;

const gate = (name: SingleGateName, target: number, angle: number | null = null): GateOp =>
  ({ name, target, control: null, angle });
const controlled = (name: ControlledGateName, control: number, target: number): GateOp =>
  ({ name, target, control, angle: null });

// diag(1, 1, 1, e^{iφ}) on two qubits, times the global phase e^{-iφ/4} left by using RZ.
const controlledPhase = (phi: number, control: number, target: number): readonly GateOp[] => [
  gate('RZ', control, phi / 2),
  gate('RZ', target, phi / 2),
  controlled('CX', control, target),
  gate('RZ', target, -phi / 2),
  controlled('CX', control, target),
];

const swap = (a: number, b: number): readonly GateOp[] => [
  controlled('CX', a, b),
  controlled('CX', b, a),
  controlled('CX', a, b),
];

// F|x⟩ = Σ_k e^{2πixk/8}|k⟩/√8, times the global phase e^{-i5π/16}.
const fourierTransform: readonly GateOp[] = [
  gate('H', 2),
  ...controlledPhase(PI / 2, 1, 2),
  ...controlledPhase(PI / 4, 0, 2),
  gate('H', 1),
  ...controlledPhase(PI / 2, 0, 1),
  gate('H', 0),
  ...swap(0, 2),
];

export const PRESETS: readonly Preset[] = [
  {
    id: 'bell',
    name: 'Bell pair',
    description: 'Entangles two qubits so their readings always agree.',
    circuit: { numQubits: 2, operations: [gate('H', 0), controlled('CX', 0, 1)] },
  },
  {
    id: 'ghz',
    name: 'GHZ state',
    description: 'Three qubits that read all 0 or all 1, with equal probability.',
    circuit: {
      numQubits: 3,
      operations: [gate('H', 0), controlled('CX', 0, 1), controlled('CX', 1, 2)],
    },
  },
  {
    id: 'interference',
    name: 'Phase interference',
    description: 'RZ changes only a phase. The last H turns it into a 75% to 25% split.',
    circuit: { numQubits: 1, operations: [gate('H', 0), gate('RZ', 0, PI / 3), gate('H', 0)] },
  },
  {
    id: 'w',
    name: 'W state',
    description: 'Exactly one of three qubits reads 1, each with probability 1/3.',
    circuit: {
      numQubits: 3,
      operations: [
        // q0 stays 0 with probability 1/3; the next three gates split the rest evenly over q1.
        gate('RY', 0, 2 * Math.acos(Math.sqrt(1 / 3))),
        gate('RY', 1, -PI / 4),
        controlled('CZ', 0, 1),
        gate('RY', 1, PI / 4),
        controlled('CX', 1, 2),
        controlled('CX', 0, 1),
        gate('X', 0),
      ],
    },
  },
  {
    id: 'fourier',
    name: 'Fourier transform',
    description: 'Takes |001⟩ to eight equal amplitudes whose phase advances by π/4 each.',
    circuit: { numQubits: 3, operations: [gate('X', 0), ...fourierTransform] },
  },
];
