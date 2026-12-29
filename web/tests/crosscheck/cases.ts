import { LESSONS } from '../../src/playground/lessons';
import { PRESETS } from '../../src/playground/model/presets';
import { CONTROLLED_GATES, MAX_OPERATIONS, MAX_QUBITS, ROTATION_GATES, SINGLE_GATES } from '../../src/playground/types';
import type { Circuit, GateOp } from '../../src/playground/types';
import { DEFAULT_START } from '../../src/playground/workspace/initial';

export interface CrosscheckCase {
  readonly id: string;
  readonly circuit: Circuit;
}

const DEFAULT_SEED = '20261229';

export function readSeed(): string {
  const seed = process.env.QUANTUMVIS_CROSSCHECK_SEED ?? DEFAULT_SEED;
  if (!/^[\w-]{1,64}$/.test(seed)) {
    throw new Error('QUANTUMVIS_CROSSCHECK_SEED must be 1 to 64 letters, digits, _ or -');
  }
  return seed;
}

// fnv-1a of the key, then mulberry32. returns values in [0, 1).
function generator(key: string): () => number {
  let state = 0x811c9dc5;
  for (const character of key) state = Math.imul(state ^ character.charCodeAt(0), 0x01000193);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function randomCircuit(seed: string, numQubits: number, length: number, index: number): Circuit {
  const random = generator(`${seed}/${numQubits}/${length}/${index}`);
  const below = (limit: number) => Math.floor(random() * limit);
  const names = numQubits > 1 ? [...SINGLE_GATES, ...CONTROLLED_GATES] : SINGLE_GATES;
  const rotations: readonly string[] = ROTATION_GATES;
  const operations = Array.from({ length }, (): GateOp => {
    const name = names[below(names.length)];
    const target = below(numQubits);
    if (name === 'CX' || name === 'CZ') {
      return { name, target, control: (target + 1 + below(numQubits - 1)) % numQubits, angle: null };
    }
    return { name, target, control: null, angle: rotations.includes(name) ? (random() - 0.5) * 8 * Math.PI : null };
  });
  return { numQubits, operations };
}

function randomCases(seed: string, length: number, count: number): CrosscheckCase[] {
  return Array.from({ length: MAX_QUBITS }, (_, qubit) => qubit + 1).flatMap(numQubits => (
    Array.from({ length: count }, (_, index) => ({
      id: `random/${numQubits}/${length}/${index}`,
      circuit: randomCircuit(seed, numQubits, length, index),
    }))
  ));
}

// everything the page can load by itself.
export function siteCases(): CrosscheckCase[] {
  return [
    { id: 'default', circuit: DEFAULT_START.circuit },
    ...PRESETS.map(({ id, circuit }) => ({ id: `preset/${id}`, circuit })),
    ...LESSONS.flatMap(lesson => lesson.steps.flatMap(({ id, circuit, task }) => [
      { id: `lesson/${lesson.id}/${id}`, circuit },
      ...(task ? [{ id: `lesson/${lesson.id}/${id}/solution`, circuit: task.solution }] : []),
    ])),
  ];
}

export const simulatorCases = (seed: string): CrosscheckCase[] => [
  ...siteCases(), ...randomCases(seed, 32, 6), ...randomCases(seed, MAX_OPERATIONS, 1),
];

// every state is rendered and read back here, so repeated circuits are loaded once.
export function pageCases(seed: string): CrosscheckCase[] {
  const distinct = new Map<string, CrosscheckCase>();
  for (const item of [...siteCases(), ...randomCases(seed, 24, 1)]) {
    const key = JSON.stringify(item.circuit);
    if (!distinct.has(key)) distinct.set(key, item);
  }
  return [...distinct.values()];
}
