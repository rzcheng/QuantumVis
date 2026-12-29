import type { BlochVector, QuantumState } from '../types';

// (⟨X⟩, ⟨Y⟩, ⟨Z⟩) of one qubit, from its reduced density matrix. the state is not renormalized.
export function blochVector(state: QuantumState, qubit: number): BlochVector {
  const { numQubits, real, imag } = state;
  if (!Number.isInteger(qubit) || qubit < 0 || qubit >= numQubits) {
    throw new RangeError(`qubit must be an integer from 0 to ${numQubits - 1}, got ${qubit}`);
  }
  const stride = 2 ** qubit;
  let re = 0;
  let im = 0;
  let z = 0;
  for (let block = 0; block < real.length; block += 2 * stride) {
    for (let zero = block; zero < block + stride; zero += 1) {
      const one = zero + stride;
      const [r0, i0, r1, i1] = [real[zero], imag[zero], real[one], imag[one]];
      // conj(a0) * a1, which sums to ρ10 = ρ01*
      re += r0 * r1 + i0 * i1;
      im += r0 * i1 - i0 * r1;
      z += r0 * r0 + i0 * i0 - r1 * r1 - i1 * i1;
    }
  }
  return { x: 2 * re, y: 2 * im, z };
}

export function blochVectors(state: QuantumState): BlochVector[] {
  return Array.from({ length: state.numQubits }, (_, qubit) => blochVector(state, qubit));
}

// 1 for a pure qubit, below 1 when it is entangled with the others.
export function blochLength(v: BlochVector): number {
  return Math.hypot(v.x, v.y, v.z);
}

// Tr(ρ²) of the single-qubit reduced state.
export function purity(v: BlochVector): number {
  return (1 + v.x * v.x + v.y * v.y + v.z * v.z) / 2;
}
