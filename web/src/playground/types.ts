// shared contracts for the browser playground; no runtime dependencies.

export const SINGLE_GATES = ['X', 'Y', 'Z', 'H', 'S', 'T', 'RX', 'RY', 'RZ'] as const;
export const ROTATION_GATES = ['RX', 'RY', 'RZ'] as const;
export const CONTROLLED_GATES = ['CX', 'CZ'] as const;
export type SingleGateName = (typeof SINGLE_GATES)[number];
export type RotationGateName = (typeof ROTATION_GATES)[number];
export type ControlledGateName = (typeof CONTROLLED_GATES)[number];
export type GateName = SingleGateName | ControlledGateName;

// editor limits, chosen so every amplitude stays visible; the simulator itself is not capped here.
export const MAX_QUBITS = 6;
export const MAX_OPERATIONS = 128;

// same fields as the python `Gate` dataclass; angles are radians.
export interface GateOp {
  readonly name: GateName;
  readonly target: number;
  readonly control: number | null;
  readonly angle: number | null;
}

// one ordered list, matching the python `Circuit`: one operation per column and per step.
export interface Circuit {
  readonly numQubits: number;
  readonly operations: readonly GateOp[];
}

// q0 is the least significant index bit. basis labels read q[n-1]…q0.
export interface QuantumState {
  readonly numQubits: number;
  readonly real: Float64Array;
  readonly imag: Float64Array;
}

export interface BlochVector {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type LessonFocus = 'circuit' | 'bloch' | 'amplitudes';

export interface LessonTask {
  readonly prompt: string;
  readonly hint: string;
  // a circuit that satisfies `check`, used by "show solution" and by tests.
  readonly solution: Circuit;
  readonly check: (circuit: Circuit) => boolean;
}

export interface LessonStep {
  readonly id: string;
  readonly title: string;
  readonly body: readonly { readonly kind: 'text' | 'math'; readonly text: string }[];
  // circuit loaded on entry, with the cursor after `cursor` operations.
  readonly circuit: Circuit;
  readonly cursor: number;
  readonly focus: LessonFocus;
  readonly task?: LessonTask;
}

export interface Lesson {
  readonly id: 'bell' | 'ghz' | 'deutsch-jozsa' | 'grover';
  readonly title: string;
  readonly summary: string;
  readonly steps: readonly LessonStep[];
}
