import type { GateName } from '../../types';

export interface GateInfo {
  readonly title: string;
  readonly effect: string;
}

export const GATE_INFO: Readonly<Record<GateName, GateInfo>> = {
  X: { title: 'Bit flip', effect: 'Swaps the amplitudes of |0⟩ and |1⟩.' },
  Y: { title: 'Bit and phase flip', effect: 'Takes |0⟩ to i|1⟩ and |1⟩ to −i|0⟩.' },
  Z: { title: 'Phase flip', effect: 'Multiplies the |1⟩ amplitude by −1.' },
  H: { title: 'Hadamard', effect: 'Takes |0⟩ or |1⟩ to an equal superposition.' },
  S: { title: 'Quarter-turn phase', effect: 'Multiplies the |1⟩ amplitude by i.' },
  T: { title: 'Eighth-turn phase', effect: 'Multiplies the |1⟩ amplitude by e^(iπ/4).' },
  RX: { title: 'X rotation', effect: 'Rotates the Bloch vector about x. Starts at π/2.' },
  RY: { title: 'Y rotation', effect: 'Rotates the Bloch vector about y. Starts at π/2.' },
  RZ: { title: 'Z rotation', effect: 'Rotates the Bloch vector about z. Starts at π/2.' },
  CX: { title: 'Controlled X', effect: 'Applies X to the target where the control is 1.' },
  CZ: { title: 'Controlled Z', effect: 'Multiplies by −1 where both qubits are 1.' },
};

export const PALETTE_GROUPS: readonly { readonly label: string; readonly gates: readonly GateName[] }[] = [
  { label: 'Pauli gates', gates: ['X', 'Y', 'Z'] },
  { label: 'Hadamard gate', gates: ['H'] },
  { label: 'Phase gates', gates: ['S', 'T'] },
  { label: 'Rotation gates', gates: ['RX', 'RY', 'RZ'] },
  { label: 'Two-qubit gates', gates: ['CX', 'CZ'] },
];
