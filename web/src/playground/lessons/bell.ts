import { fidelity, runCircuit } from '../sim/simulator';
import type { Circuit, GateOp, Lesson, QuantumState } from '../types';

const single = (name: 'H' | 'X' | 'Z', target: number): GateOp => ({ name, target, control: null, angle: null });
const cx = (control: number, target: number): GateOp => ({ name: 'CX', target, control, angle: null });
const circuit = (numQubits: number, ...operations: GateOp[]): Circuit => ({ numQubits, operations });

const PAIR = [single('H', 0), cx(0, 1)];

// real amplitudes in index order: 00, 01, 10, 11.
const target = (...real: number[]): QuantumState => ({
  numQubits: 2,
  real: Float64Array.from(real),
  imag: new Float64Array(4),
});
const PHI_PLUS = target(Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const PSI_MINUS = target(0, Math.SQRT1_2, -Math.SQRT1_2, 0);

// judges the final state, so any gate sequence and any global phase is accepted.
const prepares = (goal: QuantumState) => (candidate: Circuit): boolean =>
  candidate.numQubits === goal.numQubits && fidelity(runCircuit(candidate), goal) > 1 - 1e-9;

const text = (value: string) => ({ kind: 'text', text: value }) as const;
const math = (value: string) => ({ kind: 'math', text: value }) as const;

const bell: Lesson = {
  id: 'bell',
  title: 'Bell states',
  summary: 'Use two gates to make a pair of qubits whose results match, even though each qubit alone is 50/50.',
  steps: [
    {
      id: 'bell-one-qubit',
      title: 'Start with one qubit',
      body: [
        text('The qubit starts in |0⟩. The H gate turns it into an equal superposition of |0⟩ and |1⟩.'),
        math('H|0⟩ = (|0⟩ + |1⟩)/√2 = |+⟩'),
        text('This state is written |+⟩. Each amplitude is 1/√2, about 0.707. A probability is the squared size of an amplitude, so a measurement gives 0 or 1 with probability 1/2 each.'),
        text('The state itself is not uncertain. Its Bloch arrow has length 1 and points along +x, the direction labelled |+⟩ on the sphere. The ends of the vertical z axis are |0⟩ (+z) and |1⟩ (−z). A second H would bring the qubit back to |0⟩ exactly.'),
      ],
      circuit: circuit(1, single('H', 0)),
      cursor: 1,
      focus: 'bloch',
    },
    {
      id: 'bell-predict',
      title: 'Predict the next gate',
      body: [
        text('Now there are two qubits. Labels read q1 then q0, so |01⟩ means q1 is 0 and q0 is 1. After H on q0 the state is:'),
        math('(|00⟩ + |01⟩)/√2'),
        text('The next gate is CX with control q0 and target q1. It flips q1 in the terms where q0 is 1 and leaves the other terms alone.'),
        text('Before you step forward, decide which two labels will have nonzero amplitude after the CX.'),
      ],
      circuit: circuit(2, ...PAIR),
      cursor: 1,
      focus: 'circuit',
    },
    {
      id: 'bell-correlated',
      title: 'The results now match',
      body: [
        text('The |00⟩ term is unchanged because its control is 0. The |01⟩ term becomes |11⟩. The result is the Bell state Φ+:'),
        math('|Φ+⟩ = (|00⟩ + |11⟩)/√2'),
        text('Measuring both qubits gives 00 or 11, each with probability 1/2. The results 01 and 10 have probability 0, so the two qubits always agree.'),
        text('This does not send a message. Nobody can choose which result appears, and no gate applied to q0 alone changes the 50/50 odds of q1.'),
      ],
      circuit: circuit(2, ...PAIR),
      cursor: 2,
      focus: 'amplitudes',
    },
    {
      id: 'bell-product',
      title: 'Compare two independent qubits',
      body: [
        text('Here each qubit gets its own H and there is no CX. Each qubit alone is again 50/50, exactly as in the Bell state.'),
        math('|+⟩|+⟩ = (|00⟩ + |01⟩ + |10⟩ + |11⟩)/2'),
        text('The joint results are different. All four have probability 1/4, so the qubits agree only half the time. In Φ+ they agree every time.'),
        text('This is a product state: it can be written as one state for q1 times one state for q0. Φ+ cannot be split that way, which is what entangled means.'),
      ],
      circuit: circuit(2, single('H', 0), single('H', 1)),
      cursor: 2,
      focus: 'amplitudes',
    },
    {
      id: 'bell-arrows',
      title: 'Where did the arrows go?',
      body: [
        text('A Bloch arrow describes one qubit with the other ignored. In |+⟩|+⟩ both arrows have length 1 and point along +x. In Φ+ both have length 0.'),
        math('r(q0) = r(q1) = (0, 0, 0)'),
        text('Step back to before the CX to see q0 along +x and q1 along +z, both with length 1.'),
        text('Zero length means that qubit alone gives 50/50 along x, y and z. The pair is still in one exactly known state. The information is in how the qubits relate, not in either one alone.'),
        text('Matching 0s and 1s alone would not prove entanglement, since two copies of one hidden coin flip also match. A pair in a definite pure state whose individual arrows are shorter than 1 is entangled.'),
      ],
      circuit: circuit(2, ...PAIR),
      cursor: 2,
      focus: 'bloch',
    },
    {
      id: 'bell-four-states',
      title: 'Four Bell states',
      body: [
        text('Starting from Φ+, gates on q0 alone reach the other three Bell states. Z changes the sign between the two terms. X changes matching results into opposite ones.'),
        math('|Φ+⟩ = (|00⟩ + |11⟩)/√2'),
        math('|Φ−⟩ = (|00⟩ − |11⟩)/√2'),
        math('|Ψ+⟩ = (|01⟩ + |10⟩)/√2'),
        math('|Ψ−⟩ = (|01⟩ − |10⟩)/√2'),
        text('Step forward three times. The first Z gives Φ−, the second Z undoes it, and X gives Ψ+. All the Bloch arrows stay at length 0.'),
        text('Φ+ and Φ− have the same probabilities here, but they are different states. Add H to both qubits before measuring and Φ+ always gives matching results, while Φ− always gives opposite ones.'),
      ],
      circuit: circuit(2, ...PAIR, single('Z', 0), single('Z', 0), single('X', 0)),
      cursor: 2,
      focus: 'amplitudes',
    },
    {
      id: 'bell-build',
      title: 'Build a Bell state',
      body: [
        text('The circuit is empty and both qubits are in |0⟩. Build Φ+ yourself.'),
        math('|Φ+⟩ = (|00⟩ + |11⟩)/√2'),
        text('Only the final state is checked, so any sequence of gates that reaches it counts.'),
      ],
      circuit: circuit(2),
      cursor: 0,
      focus: 'circuit',
      task: {
        prompt: 'Using two qubits, prepare Φ+.',
        hint: 'Put one qubit in an equal superposition, then use it as the control of a CX.',
        solution: circuit(2, ...PAIR),
        check: prepares(PHI_PLUS),
      },
    },
    {
      id: 'bell-singlet',
      title: 'Make the fourth one',
      body: [
        text('The circuit starts at Φ+. Change it into Ψ−, which has opposite results and a minus sign between its terms.'),
        math('|Ψ−⟩ = (|01⟩ − |10⟩)/√2'),
        text('You may end up with (|10⟩ − |01⟩)/√2 instead. That is Ψ− multiplied by −1. A factor on the whole state is a global phase, which no measurement can detect, so it counts as the same state.'),
        text('The sign between the two terms is different: it is a relative phase, and it separates Ψ− from Ψ+.'),
      ],
      circuit: circuit(2, ...PAIR),
      cursor: 2,
      focus: 'circuit',
      task: {
        prompt: 'Using two qubits, prepare Ψ−, up to a global phase.',
        hint: 'You need one gate that changes the sign between the terms and one that swaps matching results for opposite ones. Both can go on the same qubit.',
        solution: circuit(2, ...PAIR, single('Z', 0), single('X', 0)),
        check: prepares(PSI_MINUS),
      },
    },
  ],
};

export default bell;
