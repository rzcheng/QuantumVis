import { fidelity, runCircuit } from '../sim/simulator';
import type { Circuit, GateOp, Lesson, LessonStep, QuantumState, SingleGateName } from '../types';

const gate = (name: SingleGateName, target: number, angle: number | null = null): GateOp => ({
  name,
  target,
  control: null,
  angle,
});
const cx = (control: number, target: number): GateOp => ({ name: 'CX', target, control, angle: null });
const cz = (control: number, target: number): GateOp => ({ name: 'CZ', target, control, angle: null });
const circuit = (numQubits: number, ...operations: GateOp[]): Circuit => ({ numQubits, operations });
const text = (value: string) => ({ kind: 'text', text: value }) as const;
const math = (value: string) => ({ kind: 'math', text: value }) as const;

const chain: readonly GateOp[] = [gate('H', 0), cx(0, 1), cx(1, 2)];

// (|0…0⟩ + e^{i phase}|1…1⟩)/√2, written out so checks do not depend on a reference circuit.
function ghzState(numQubits: number, phase: number): QuantumState {
  const size = 2 ** numQubits;
  const real = new Float64Array(size);
  const imag = new Float64Array(size);
  real[0] = Math.SQRT1_2;
  real[size - 1] = Math.SQRT1_2 * Math.cos(phase);
  imag[size - 1] = Math.SQRT1_2 * Math.sin(phase);
  return { numQubits, real, imag };
}

const reaches =
  (target: QuantumState) =>
  (candidate: Circuit): boolean =>
    candidate.numQubits === target.numQubits && fidelity(runCircuit(candidate), target) > 1 - 1e-9;

const steps: readonly LessonStep[] = [
  {
    id: 'ghz-extend-bell',
    title: 'From two qubits to three',
    body: [
      text('H on q0 and CX q0 → q1 make a Bell pair. The third qubit, q2, is still in |0⟩ and shares nothing with the pair.'),
      math('(|000⟩ + |011⟩)/√2'),
      text('Labels read q2 q1 q0, so q2 is the leftmost digit. To bring q2 in, it must flip in the |011⟩ branch and stay put in the |000⟩ branch. The result is the three-qubit GHZ state, named after Greenberger, Horne and Zeilinger.'),
      math('GHZ = (|000⟩ + |111⟩)/√2'),
    ],
    circuit: circuit(3, gate('H', 0), cx(0, 1)),
    cursor: 2,
    focus: 'circuit',
    task: {
      prompt: 'Add one gate so that only |000⟩ and |111⟩ remain, each with probability 1/2.',
      hint: 'Use a CX with target q2. Its control can be either qubit that is already in the pair.',
      solution: circuit(3, ...chain),
      check: reaches(ghzState(3, 0)),
    },
  },
  {
    id: 'ghz-chain-fan-out',
    title: 'Two layouts, one state',
    body: [
      text('A chain passes the bit along: CX q0 → q1, then CX q1 → q2. A fan-out uses q0 as the control both times: CX q0 → q1, then CX q0 → q2. This step loads the fan-out.'),
      text('After the first CX, q0 and q1 hold the same bit in both branches. The last CX therefore does the same thing whichever of them controls it, and both layouts end with identical amplitudes.'),
      math('|000⟩ → |000⟩,  |011⟩ → |111⟩'),
      text('This works because of the state the CX acts on. The two circuits are not equal as operations: starting from |001⟩ without the H, the chain gives |111⟩ and so does the fan-out, but starting from |010⟩ the chain gives |110⟩ and the fan-out leaves |010⟩.'),
    ],
    circuit: circuit(3, gate('H', 0), cx(0, 1), cx(0, 2)),
    cursor: 3,
    focus: 'circuit',
  },
  {
    id: 'ghz-bloch-zero',
    title: 'All three arrows vanish',
    body: [
      text('Step forward and watch the spheres. H puts the q0 arrow along +x with length 1. The first CX shrinks the q0 and q1 arrows to zero while q2 still points along +z. The second CX shrinks q2 as well.'),
      math('r(q0) = r(q1) = r(q2) = (0, 0, 0)'),
      text('A zero arrow means that this qubit, measured alone along any axis, gives each result with probability 1/2. The three-qubit state itself is still pure and fully known. The information is in how the qubits relate, which single-qubit spheres cannot show.'),
    ],
    circuit: circuit(3, ...chain),
    cursor: 1,
    focus: 'bloch',
  },
  {
    id: 'ghz-partial',
    title: 'Partly entangled',
    body: [
      text('Replace H with RY(π/3) and keep the same two CX gates. The branches are the same but their weights are not.'),
      math('(√3/2)|000⟩ + (1/2)|111⟩'),
      text('The probabilities are 3/4 and 1/4. Each arrow points along +z with length 1/2, between 1 for a qubit that is unentangled and 0 for a GHZ qubit.'),
      text('For a pure state of the whole register, an arrow shorter than 1 means that qubit is entangled with the rest. The length alone does not say which qubits it is entangled with.'),
    ],
    circuit: circuit(3, gate('RY', 0, Math.PI / 3), cx(0, 1), cx(1, 2)),
    cursor: 3,
    focus: 'bloch',
  },
  {
    id: 'ghz-trace-out',
    title: 'Lose one qubit',
    body: [
      text('Suppose q2 is lost and only q0 and q1 can be measured. Averaging over q2 (tracing it out) gives their two-qubit density matrix.'),
      math('ρ(q1 q0) = ½|00⟩⟨00| + ½|11⟩⟨11|'),
      text('This is a classical mixture: the pair is 00 half the time and 11 half the time, like two copies of one coin toss. The bits always agree, but the pair has no entanglement left. The GHZ state is symmetric, so losing q0 or q1 leaves the same mixture.'),
      text('A Bell pair has the same two diagonal entries, plus off-diagonal terms ½|00⟩⟨11| and ½|11⟩⟨00|. They show up when both qubits are measured along x: the average product of the two ±1 results is 1 for the Bell pair and 0 for this mixture.'),
      text('The panels here show the full state and single-qubit arrows, so this two-qubit matrix is not drawn.'),
    ],
    circuit: circuit(3, ...chain),
    cursor: 3,
    focus: 'amplitudes',
  },
  {
    id: 'ghz-w-state',
    title: 'A different kind: the W state',
    body: [
      text('This longer circuit prepares the W state, where exactly one of the three qubits is 1.'),
      math('W = (|001⟩ + |010⟩ + |100⟩)/√3'),
      text('All three qubits are entangled here too, but the state is not GHZ. There are three outcomes with probability 1/3 instead of two with 1/2, and each arrow points along +z with length 1/3 instead of 0.'),
      text('The two also differ when a qubit is lost. Trace out any one qubit of W and the remaining pair is still entangled:'),
      math('ρ = ⅓|00⟩⟨00| + ⅔|Ψ⁺⟩⟨Ψ⁺|,  Ψ⁺ = (|01⟩ + |10⟩)/√2'),
      text('So neither state is simply more entangled than the other. GHZ has no pairwise entanglement, while W keeps some in every pair.'),
    ],
    circuit: circuit(
      3,
      // q0 is 1 with probability 2/3, then ry, cz, ry splits that branch evenly over q1.
      gate('RY', 0, 2 * Math.atan(Math.SQRT2)),
      gate('RY', 1, -Math.PI / 4),
      cz(0, 1),
      gate('RY', 1, Math.PI / 4),
      cx(1, 0),
      // q2 becomes 1 only where q0 and q1 are both 0.
      gate('X', 2),
      cx(0, 2),
      cx(1, 2),
    ),
    cursor: 8,
    focus: 'amplitudes',
  },
  {
    id: 'ghz-phase-kick',
    title: 'A phase that belongs to no single qubit',
    body: [
      text('Z multiplies the amplitude by −1 wherever its qubit is 1. In GHZ, all three qubits are 1 in the same branch, so Z on q0, q1 or q2 gives exactly the same state.'),
      math('(|000⟩ − |111⟩)/√2'),
      text('RZ(φ) on any one qubit adds φ to the relative phase. It also adds a global phase, which no measurement can detect, so RZ(π) and Z give the same physical state. Starting from the GHZ state with a plus sign, before the Z:'),
      math('RZ(φ): (|000⟩ + e^{iφ}|111⟩)/√2, up to global phase'),
      text('The circuit here already ends in Z, so its relative phase starts at π and an RZ(φ) placed after it gives π + φ.'),
      text('The probabilities and all three arrows stay as they were. The sign can still be measured: put H on every qubit, and the plus state gives only results with an even number of 1s, the minus state only results with an odd number.'),
    ],
    circuit: circuit(3, ...chain, gate('Z', 2)),
    cursor: 4,
    focus: 'amplitudes',
    task: {
      prompt: 'Change the relative phase from −1 to +i, so the state is (|000⟩ + i|111⟩)/√2.',
      hint: 'Remove Z, then add a quarter-turn phase, S or RZ(π/2), on any one qubit after the CX gates.',
      solution: circuit(3, ...chain, gate('S', 1)),
      check: reaches(ghzState(3, Math.PI / 2)),
    },
  },
  {
    id: 'ghz-four-qubits',
    title: 'Four qubits, and a trap',
    body: [
      text('This circuit makes two separate Bell pairs, q0 with q1 and q2 with q3. All four arrows are zero, exactly as in a four-qubit GHZ state, but the pairs share nothing with each other.'),
      math('½(|0000⟩ + |0011⟩ + |1100⟩ + |1111⟩)'),
      text('Zero arrows alone do not identify a GHZ state. The amplitudes do: here there are four outcomes with probability 1/4, while GHZ has only two with probability 1/2.'),
      math('GHZ₄ = (|0000⟩ + |1111⟩)/√2'),
    ],
    circuit: circuit(4, gate('H', 0), cx(0, 1), gate('H', 2), cx(2, 3)),
    cursor: 4,
    focus: 'bloch',
    task: {
      prompt: 'Turn the two pairs into one four-qubit GHZ state.',
      hint: 'Only one H is needed. Replace the H on q2 with a CX that takes its control from the first pair.',
      solution: circuit(4, ...chain, cx(2, 3)),
      check: reaches(ghzState(4, 0)),
    },
  },
];

const ghz: Lesson = {
  id: 'ghz',
  title: 'GHZ states',
  summary: 'Extend a Bell pair to three and four qubits, and see what single-qubit arrows can and cannot tell you.',
  steps,
};

export default ghz;
