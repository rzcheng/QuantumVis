import { applyGate, runCircuit } from '../sim/simulator';
import type { Circuit, GateOp, Lesson, LessonStep, QuantumState } from '../types';

// q0 and q1 hold the input x, q2 is the ancilla the oracle writes to.
const NUM_QUBITS = 3;
const ANCILLA = 2;
const EPSILON = 1e-9;

const gate = (name: 'X' | 'H', target: number): GateOp => ({ name, target, control: null, angle: null });
const cx = (control: number): GateOp => ({ name: 'CX', target: ANCILLA, control, angle: null });
const circuitOf = (...operations: GateOp[]): Circuit => ({ numQubits: NUM_QUBITS, operations });

const PREPARE: readonly GateOp[] = [gate('X', ANCILLA), gate('H', ANCILLA), gate('H', 0), gate('H', 1)];
const RECOMBINE: readonly GateOp[] = [gate('H', 0), gate('H', 1)];
const algorithm = (...oracle: GateOp[]): Circuit => circuitOf(...PREPARE, ...oracle, ...RECOMBINE);

const text = (value: string) => ({ kind: 'text', text: value }) as const;
const math = (value: string) => ({ kind: 'math', text: value }) as const;

function sameState(a: QuantumState, b: QuantumState): boolean {
  return a.real.every((value, i) =>
    Math.abs(value - b.real[i]) < EPSILON && Math.abs(a.imag[i] - b.imag[i]) < EPSILON);
}

// f(0..3) when the operations act as |x⟩|y⟩ → |x⟩|y ⊕ f(x)⟩ up to one global phase, else null.
function truthTable(operations: readonly GateOp[]): number[] | null {
  const table: number[] = [];
  let phase: readonly [number, number] | null = null;
  for (let index = 0; index < 8; index += 1) {
    let state: QuantumState = { numQubits: NUM_QUBITS, real: new Float64Array(8), imag: new Float64Array(8) };
    state.real[index] = 1;
    for (const op of operations) state = applyGate(state, op);
    const input = index & 3;
    const y = index >> ANCILLA;
    const output = [input, input | 4].find((i) =>
      Math.abs(Math.hypot(state.real[i], state.imag[i]) - 1) < EPSILON);
    if (output === undefined) return null;
    const value = (output >> ANCILLA) ^ y;
    if (y === 0) table[input] = value;
    else if (table[input] !== value) return null;
    phase ??= [state.real[output], state.imag[output]];
    if (Math.hypot(state.real[output] - phase[0], state.imag[output] - phase[1]) > EPSILON) return null;
  }
  return table;
}

// judges the oracle itself: the final readout cannot tell f from its complement.
function implementsTable(circuit: Circuit, wanted: readonly number[]): boolean {
  const { numQubits, operations } = circuit;
  if (numQubits !== NUM_QUBITS || operations.length < PREPARE.length + RECOMBINE.length) return false;
  const prepared = runCircuit(circuitOf(...operations.slice(0, PREPARE.length)));
  if (!sameState(prepared, runCircuit(circuitOf(...PREPARE)))) return false;
  const ending = operations.slice(-RECOMBINE.length);
  if (!RECOMBINE.every(({ target }) => ending.some((op) => op.name === 'H' && op.target === target))) return false;
  const table = truthTable(operations.slice(PREPARE.length, -RECOMBINE.length));
  return table !== null && table.every((value, input) => value === wanted[input]);
}

const steps: readonly LessonStep[] = [
  {
    id: 'dj-promise',
    title: 'A function with a promise',
    body: [
      text('A hidden function f takes two bits, x = q1q0, and returns one bit. You are promised it is either constant (the same output for all four inputs) or balanced (0 for two inputs and 1 for the other two). The task is to decide which.'),
      text('You can only use f through an oracle, a circuit block that adds f(x) to a third qubit, the ancilla q2:'),
      math('U_f |x⟩|y⟩ = |x⟩|y ⊕ f(x)⟩'),
      text('Here f(x) = x0, which is one CX from q0 to q2. The X on q0 sets x = 01. The oracle then flips q2, so f(01) = 1 and the state is |101⟩, read as q2 q1 q0.'),
    ],
    circuit: circuitOf(gate('X', 0), cx(0)),
    cursor: 2,
    focus: 'circuit',
  },
  {
    id: 'dj-classical',
    title: 'Counting classical queries',
    body: [
      text('This circuit asks the same oracle about x = 10. The ancilla stays 0, so f(10) = 0. Together with f(01) = 1, that is two different answers, and f must be balanced.'),
      text('You cannot count on that luck. Inputs 00 and 10 both return 0 for this f, which looks constant so far. A deterministic classical method that must never be wrong needs, in the worst case for n input bits:'),
      math('2ⁿ⁻¹ + 1 queries = 3 for n = 2'),
      text('Allowing a small chance of error changes the picture. Query k inputs chosen independently at random and answer "constant" if all the results agree. A constant f is never misjudged, and a balanced f is misjudged with probability 2¹⁻ᵏ. Five queries give 1/16, whatever n is.'),
    ],
    circuit: circuitOf(gate('X', 1), cx(0)),
    cursor: 2,
    focus: 'circuit',
  },
  {
    id: 'dj-prepare',
    title: 'Prepare the inputs and the ancilla',
    body: [
      text('H on q0 and q1 puts the input register in an equal superposition of 00, 01, 10 and 11. X then H puts the ancilla in |−⟩:'),
      math('|−⟩ = (|0⟩ − |1⟩)/√2'),
      text('All eight amplitudes have size 1/√8 ≈ 0.3536, so each basis state has probability 1/8. The four with q2 = 1 are negative. That minus sign is what the oracle will act on.'),
    ],
    circuit: algorithm(cx(0)),
    cursor: 4,
    focus: 'amplitudes',
  },
  {
    id: 'dj-kickback',
    title: 'Phase kickback',
    body: [
      text('Flipping |−⟩ swaps its two terms, which only multiplies it by −1. So when f(x) = 1 the ancilla keeps its state and the minus sign attaches to |x⟩:'),
      math('U_f |x⟩|−⟩ = (−1)^f(x) |x⟩|−⟩'),
      text('The CX has now been applied, and f(x) = x0. Although q2 is the target, its Bloch vector still points along −x. It is the control q0 that turned, from +x to −x. Step back one operation to compare.'),
      text('No probability changed: all eight are still 1/8. The answer is held in the signs, so measuring now would give a random input and tell you nothing about f.'),
    ],
    circuit: algorithm(cx(0)),
    cursor: 5,
    focus: 'bloch',
  },
  {
    id: 'dj-constant',
    title: 'Constant oracles read 00',
    body: [
      text('There are two constant functions. For f = 0 the oracle is empty. For f = 1 it is an X on the ancilla, shown here. That X multiplies the whole state by −1, a global phase that no measurement can detect.'),
      text('All four inputs keep the same relative sign, so the last two H gates undo the first two and return the inputs to 00.'),
      math('P(q1q0 = 00) = 1'),
      text('Two bars remain, |000⟩ and |100⟩, each with probability 1/2. They differ only in the ancilla, which is still in |−⟩ and is ignored. Add them to get the probability that the inputs read 00.'),
    ],
    circuit: algorithm(gate('X', ANCILLA)),
    cursor: 7,
    focus: 'amplitudes',
  },
  {
    id: 'dj-balanced',
    title: 'Balanced oracles never read 00',
    body: [
      text('The final H gates send every input to 00 with the same weight, 1/4 once the first pair of H gates is included. The input amplitude for 00 is therefore the average of the four signs:'),
      math('a(00) = ¼ Σₓ (−1)^f(x)'),
      text('A balanced f contributes two +1 and two −1, which cancel exactly, so P(00) = 0. A constant f contributes four equal signs, so P(00) = 1.'),
      text('With f(x) = x0 the inputs read 01 with certainty. Any result other than 00 means balanced, and the oracle was used once.'),
    ],
    circuit: algorithm(cx(0)),
    cursor: 7,
    focus: 'amplitudes',
  },
  {
    id: 'dj-parity',
    title: 'The other balanced functions',
    body: [
      text('Two CX gates onto the ancilla add both input bits, giving the parity f(x) = x0 ⊕ x1. Both gates belong to the oracle, so together they count as one query. The inputs now read 11.'),
      text('Two inputs have six balanced functions. Three are x0, x1 and x0 ⊕ x1, which make the inputs read 01, 10 and 11. The other three are their complements, made by adding an X on q2.'),
      text('A complement reverses all four signs, which is again only a global phase. The inputs read the same as before, so this circuit tells constant from balanced but not f from its complement.'),
    ],
    circuit: algorithm(cx(0), cx(1)),
    cursor: 8,
    focus: 'amplitudes',
  },
  {
    id: 'dj-task',
    title: 'Build a balanced oracle',
    body: [
      text('The circuit has an empty oracle, so it currently computes f = 0 and the inputs read 00. Replace it with an oracle for a function that returns 1 when the two input bits are equal:'),
      math('f(00) = 1, f(01) = 0, f(10) = 0, f(11) = 1'),
      text('Two outputs are 1 and two are 0, so f is balanced. When it works, the inputs read 11 at the end. The check looks at the oracle itself, because the complement of f would give the same reading.'),
    ],
    circuit: algorithm(),
    cursor: 4,
    focus: 'circuit',
    task: {
      prompt: 'Add gates between the first four gates and the last two H gates so that they flip q2 exactly when q0 and q1 are equal. Leave the other six gates in place.',
      hint: 'Two CX gates onto q2 compute x0 ⊕ x1, which is 1 when the bits differ. You need the opposite value.',
      solution: algorithm(cx(0), cx(1), gate('X', ANCILLA)),
      check: (circuit) => implementsTable(circuit, [1, 0, 0, 1]),
    },
  },
  {
    id: 'dj-limits',
    title: 'What the result does and does not show',
    body: [
      text('For an exact answer, one quantum query replaces the 2ⁿ⁻¹ + 1 a deterministic classical method may need. If a small error is acceptable, a few random classical queries are enough for any n, as you saw earlier. The large separation is for exact answers only.'),
      text('The promise matters too. This circuit uses CZ on q0 and q1 to apply the signs of f(x) = x0 AND x1 directly. That f returns 1 for one input out of four, so it is neither constant nor balanced.'),
      math('a(00) = (1 + 1 + 1 − 1)/4 = ½, P(00) = ¼'),
      text('All four input readings now have probability 1/4. Without the promise, reading 00 only rules out balanced, and any other reading only rules out constant.'),
    ],
    circuit: algorithm({ name: 'CZ', target: 1, control: 0, angle: null }),
    cursor: 7,
    focus: 'amplitudes',
  },
];

const deutschJozsa: Lesson = {
  id: 'deutsch-jozsa',
  title: 'Deutsch-Jozsa',
  summary: 'Use phase kickback and interference to tell a constant function from a balanced one with a single oracle query.',
  steps,
};

export default deutschJozsa;
