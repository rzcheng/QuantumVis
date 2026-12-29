import type { GateOp, QuantumState } from '../types';
import { applyGate, applyMatrix, matrixOf } from './simulator';

type Matrix = ReturnType<typeof matrixOf>;

// diag(1, e^{iφ})
function phaseMatrix(phi: number): Matrix {
  return [1, 0, 0, 0, 0, 0, Math.cos(phi), Math.sin(phi)];
}

// G^t = ((1+w)/2) I + ((1-w)/2) G with w = e^{iπt}, for any G with G² = I.
function involutionPower(g: Matrix, t: number): Matrix {
  const re = Math.cos(Math.PI * t);
  const im = Math.sin(Math.PI * t);
  const entry = (gRe: number, gIm: number, identity: number): [number, number] => [
    (identity * (1 + re) + (1 - re) * gRe + im * gIm) / 2,
    (identity * im + (1 - re) * gIm - im * gRe) / 2,
  ];
  return [
    ...entry(g[0], g[1], 1),
    ...entry(g[2], g[3], 0),
    ...entry(g[4], g[5], 0),
    ...entry(g[6], g[7], 1),
  ];
}

function fractionalMatrix(op: GateOp, t: number): Matrix {
  switch (op.name) {
    case 'RX':
    case 'RY':
    case 'RZ':
      if (op.angle === null) throw new Error(`${op.name} requires an angle`);
      return matrixOf({ ...op, angle: op.angle * t });
    case 'S':
      return phaseMatrix((Math.PI / 2) * t);
    case 'T':
      return phaseMatrix((Math.PI / 4) * t);
    case 'Z':
    case 'CZ':
      return phaseMatrix(Math.PI * t);
    case 'CX':
      return involutionPower(matrixOf({ ...op, name: 'X', control: null }), t);
    case 'X':
    case 'Y':
    case 'H':
      return involutionPower(matrixOf(op), t);
  }
}

// U^t on the branch that reaches U with its exact phase, so t -> 1 has no jump.
export function applyFractionalGate(state: QuantumState, op: GateOp, t: number): QuantumState {
  if (Number.isNaN(t)) throw new Error('gate fraction must be a number');
  if (t <= 0) return state;
  if (t >= 1) return applyGate(state, op);
  return applyMatrix(state, fractionalMatrix(op, t), op.target, op.control);
}
