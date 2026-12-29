import type { Circuit, GateOp, Lesson, QuantumState } from '../types';
import { applyGate, fidelity, runCircuit, runPrefixes } from '../sim/simulator';

const single = (name: 'H' | 'X' | 'T', target: number): GateOp => ({ name, target, control: null, angle: null });
const rz = (target: number, angle: number): GateOp => ({ name: 'RZ', target, control: null, angle });
const cx = (control: number, target: number): GateOp => ({ name: 'CX', target, control, angle: null });
const cz: GateOp = { name: 'CZ', target: 1, control: 0, angle: null };
const circuit = (numQubits: number, ...operations: readonly GateOp[]): Circuit => ({ numQubits, operations });
const text = (value: string) => ({ kind: 'text', text: value }) as const;
const math = (value: string) => ({ kind: 'math', text: value }) as const;

// phase -1 on |111> only. the rz angles sum to zero, so this is exact with no leftover global phase.
const CCZ: readonly GateOp[] = [
  cx(1, 2), rz(2, -Math.PI / 4),
  cx(0, 2), rz(2, Math.PI / 4),
  cx(1, 2), rz(2, -Math.PI / 4),
  cx(0, 2), rz(2, Math.PI / 4),
  cx(0, 1), rz(1, -Math.PI / 4),
  cx(0, 1), rz(1, Math.PI / 4),
  single('T', 0),
];

const layer = (name: 'H' | 'X', numQubits: number): readonly GateOp[] =>
  Array.from({ length: numQubits }, (_, qubit) => single(name, qubit));

const diffusion = (numQubits: number, flipAllOnes: readonly GateOp[]): readonly GateOp[] => [
  ...layer('H', numQubits), ...layer('X', numQubits),
  ...flipAllOnes,
  ...layer('X', numQubits), ...layer('H', numQubits),
];

const START_2 = layer('H', 2);
const DIFFUSION_2 = diffusion(2, [cz]);
const MARK_01: readonly GateOp[] = [single('X', 1), cz, single('X', 1)];
const search2 = (oracle: readonly GateOp[]) => circuit(2, ...START_2, ...oracle, ...DIFFUSION_2);

const START_3 = layer('H', 3);
const MARK_101: readonly GateOp[] = [single('X', 1), ...CCZ, single('X', 1)];
const ITERATION_3: readonly GateOp[] = [...MARK_101, ...diffusion(3, CCZ)];
const search3 = (iterations: number) =>
  circuit(3, ...START_3, ...Array.from({ length: iterations }, () => ITERATION_3).flat());
const after3 = (iterations: number) => START_3.length + iterations * ITERATION_3.length;

const CHECK_TOLERANCE = 1e-9;
const UNIFORM_2 = runCircuit(circuit(2, ...START_2));

// the four basis states plus the uniform state fix a two-qubit unitary up to global phase.
const PROBES: readonly QuantumState[] = [
  ...[0, 1, 2, 3].map(index => {
    const real = new Float64Array(4);
    real[index] = 1;
    return { numQubits: 2, real, imag: new Float64Array(4) };
  }),
  UNIFORM_2,
];

const matches = (a: QuantumState, b: QuantumState) => Math.abs(fidelity(a, b) - 1) < CHECK_TOLERANCE;
const sameAction = (a: readonly GateOp[], b: readonly GateOp[]) =>
  PROBES.every(probe => matches(a.reduce(applyGate, probe), b.reduce(applyGate, probe)));

// preparing |01> directly gives the same final state, so the three parts of the search are checked separately.
function marks01(candidate: Circuit): boolean {
  if (candidate.numQubits !== 2) return false;
  const { operations } = candidate;
  const start = runPrefixes(candidate).findIndex(state => matches(state, UNIFORM_2));
  if (start < 0) return false;
  for (let end = operations.length; end >= start; end -= 1) {
    if (sameAction(operations.slice(end), DIFFUSION_2)) {
      return sameAction(operations.slice(start, end), MARK_01);
    }
  }
  return false;
}

const grover: Lesson = {
  id: 'grover',
  title: 'Grover search',
  summary: 'Mark one item with a sign, turn that sign into probability, and see why you must stop at the right time.',
  steps: [
    {
      id: 'grover-superposition',
      title: 'Start with every item equal',
      body: [
        text('Two qubits label four items: |00⟩, |01⟩, |10⟩ and |11⟩. One of them is the item we want. The search starts with no preference, so H on each qubit gives all four the same amplitude.'),
        math('|s⟩ = (|00⟩ + |01⟩ + |10⟩ + |11⟩)/2'),
        text('Each amplitude is 1/2 and each probability is 1/4. Measuring now would be a random guess.'),
      ],
      circuit: circuit(2, ...START_2),
      cursor: 2,
      focus: 'amplitudes',
    },
    {
      id: 'grover-oracle',
      title: 'Mark |11⟩ with a sign',
      body: [
        text('The oracle is the part of the circuit that recognises the wanted item. It multiplies that item’s amplitude by −1 and leaves the others alone. For |11⟩, a single CZ does this.'),
        math('(|00⟩ + |01⟩ + |10⟩ − |11⟩)/2'),
        text('The phase of |11⟩ is now π, but every probability is still 1/4. Measuring here would reveal nothing about the mark. Something has to turn the sign into a difference in size.'),
      ],
      circuit: circuit(2, ...START_2, cz),
      cursor: 3,
      focus: 'amplitudes',
    },
    {
      id: 'grover-mean',
      title: 'Reflect about the mean',
      body: [
        text('The next stage is called diffusion. It replaces each amplitude a with its mirror image on the other side of the mean amplitude m.'),
        math('a → 2m − a'),
        math('m = (1/2 + 1/2 + 1/2 − 1/2)/4 = 1/4'),
        math('unmarked: 2 · 1/4 − 1/2 = 0'),
        math('marked: 2 · 1/4 + 1/2 = 1'),
        text('The negative amplitude lies furthest from the mean, so it gains the most. The cursor is just after the oracle. Step forward to watch the diffusion gates run.'),
      ],
      circuit: search2([cz]),
      cursor: 3,
      focus: 'amplitudes',
    },
    {
      id: 'grover-diffusion',
      title: 'Diffusion built from gates',
      body: [
        text('Diffusion is the layers H, X, CZ, X, H. The outer H and X layers move the uniform state |s⟩ to |11⟩ and back, so the CZ between them flips the sign of |s⟩ alone.'),
        math('H X CZ X H = I − 2|s⟩⟨s| = −(2|s⟩⟨s| − I)'),
        text('The bracket on the right is the reflection about the mean. The extra minus sign is a global phase, which no measurement can detect. It is why the final amplitude shows as −1 instead of 1.'),
        math('P(|11⟩) = |−1|² = 1'),
        text('With four items and one marked, a single iteration of oracle plus diffusion finds the item with certainty.'),
      ],
      circuit: search2([cz]),
      cursor: 12,
      focus: 'circuit',
    },
    {
      id: 'grover-mark-another',
      title: 'Mark a different item',
      body: [
        text('Only the oracle knows which item is wanted. The diffusion gates are the same for every choice.'),
        text('CZ always acts on |11⟩. To mark another item, use X gates to move that item onto |11⟩, apply the CZ, then undo the X gates.'),
      ],
      circuit: search2([cz]),
      cursor: 12,
      focus: 'circuit',
      task: {
        prompt: 'Change the oracle so the search finds |01⟩, which means q1 = 0 and q0 = 1. Keep the two opening H gates and the diffusion gates as they are. The check looks at the oracle itself: given any single basis state, it must return that same state, with a minus sign only for |01⟩.',
        hint: 'The oracle is the first CZ. In |01⟩ only q1 is 0, so put an X on q1 just before that CZ and another just after it. A single X can still end on |01⟩, but on its own it swaps basis states instead of only marking one.',
        solution: search2(MARK_01),
        check: marks01,
      },
    },
    {
      id: 'grover-three-qubits',
      title: 'Eight items, one marked',
      body: [
        text('Three qubits label eight items, and we mark |101⟩. The oracle needs a sign flip that depends on all three qubits, called CCZ. This gate set has no CCZ, so it is built from 13 gates: six CX, three RZ(−π/4), three RZ(π/4) and one T.'),
        math('4abc = a + b + c − (a⊕b) − (a⊕c) − (b⊕c) + (a⊕b⊕c)'),
        text('Here a, b and c are the qubit values. The CX gates form the XOR terms and the phase gates turn each term by π/4. The turns add up to π for |111⟩ and cancel for every other state.'),
        text('An X on q1 before and after the CCZ moves the mark to |101⟩. Its amplitude is now −1/√8 and the other seven are 1/√8, so every probability is still 1/8.'),
      ],
      circuit: circuit(3, ...START_3, ...MARK_101),
      cursor: START_3.length + MARK_101.length,
      focus: 'amplitudes',
    },
    {
      id: 'grover-one-iteration',
      title: 'One iteration is not enough',
      body: [
        text('Diffusion on three qubits has the same shape, with CCZ in the middle. With eight items the mean stays closer to the unmarked amplitudes, so one reflection does not cancel them.'),
        math('m = (7 − 1)/(8√8) = 0.75/√8'),
        math('marked: (1.5 + 1)/√8, so P(|101⟩) = 6.25/8 = 0.78125'),
        math('each other item: (1.5 − 1)/√8, so P = 0.25/8 = 0.03125'),
        text('All the displayed amplitudes also carry the global minus sign from the diffusion circuit. The probabilities do not depend on it.'),
      ],
      circuit: search3(1),
      cursor: after3(1),
      focus: 'amplitudes',
    },
    {
      id: 'grover-two-iterations',
      title: 'Repeat the iteration',
      body: [
        text('Run the oracle and diffusion again. The oracle flips the marked amplitude, and the second reflection pushes it further from the rest.'),
        math('P(|101⟩) = 121/128 = 0.9453125'),
        math('each other item: P = 1/128 = 0.0078125'),
        text('The search can still return a wrong item, about 5.5% of the time. You can check the measured item with the oracle’s own test and run the search again if it fails.'),
      ],
      circuit: search3(2),
      cursor: after3(2),
      focus: 'amplitudes',
    },
    {
      id: 'grover-overshoot',
      title: 'A third iteration makes it worse',
      body: [
        text('Each iteration rotates the state by a fixed angle 2θ in the plane spanned by the marked item and the uniform state. Nothing stops the rotation at the answer.'),
        math('sin θ = 1/√8, θ ≈ 20.7°'),
        math('P after k iterations = sin²((2k + 1)θ)'),
        text('After two iterations the angle is about 103.5°, just past the ideal 90°. A third takes it to about 144.9°.'),
        math('P(|101⟩) = 169/512 = 0.330078125'),
        text('The number of iterations has to be chosen in advance. Measuring partway to check progress would collapse the state.'),
      ],
      circuit: search3(3),
      cursor: after3(3),
      focus: 'amplitudes',
    },
    {
      id: 'grover-cost',
      title: 'What the search costs',
      body: [
        text('Cost here means oracle queries: how many times the test for the wanted item is used. For N items with one marked:'),
        math('Grover: about (π/4)√N queries'),
        math('checking items one by one: about N/2 queries on average'),
        text('For N = 1,000,000 that is about 785 queries against about 500,000. The saving is quadratic, not exponential, and √N still grows exponentially with the number of qubits.'),
        text('The oracle must be able to recognise the answer. Ours has |101⟩ wired in, so it shows the mechanism and does not discover anything new. A useful oracle would test each candidate against a condition, and the gates for that test are part of every query.'),
        text('These are query counts, not running times. They do not say that a quantum computer would finish sooner than an ordinary one.'),
      ],
      circuit: search3(2),
      cursor: after3(2),
      focus: 'circuit',
    },
  ],
};

export default grover;
