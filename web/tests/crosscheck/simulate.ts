// runs in node and, bundled, inside chromium. no node or dom apis here.
import { runPrefixes } from '../../src/playground/sim/simulator';
import type { CrosscheckCase } from './cases';

// json text keeps every double exact; nan and infinity become null, which the comparator rejects.
export function simulateCases(cases: readonly CrosscheckCase[]): string {
  return JSON.stringify(cases.map(({ id, circuit }) => ({
    id,
    states: runPrefixes(circuit).map(({ real, imag }, step) => ({
      step, real: Array.from(real), imag: Array.from(imag),
    })),
  })));
}
