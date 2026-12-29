import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CrosscheckCase } from './cases';

export interface CaseStates {
  readonly id: string;
  readonly states: readonly { readonly step: number }[];
}

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

// the circuits and expected counts come from `cases`, never from what the simulator returned.
export function compareWithPython(
  kind: 'states' | 'page', source: string, seed: string,
  cases: readonly CrosscheckCase[], results: readonly CaseStates[],
): void {
  const states = cases.reduce((sum, { circuit }) => sum + circuit.operations.length + 1, 0);
  expect(results.map(result => result.id)).toEqual(cases.map(item => item.id));
  const file = test.info().outputPath(`${kind}.json`);
  writeFileSync(file, JSON.stringify({
    schema_version: 1, kind, source, seed,
    cases: cases.map(({ id, circuit }, index) => ({
      id,
      num_qubits: circuit.numQubits,
      operations: circuit.operations.map(op => [op.name, op.target, op.control, op.angle]),
      states: results[index].states,
    })),
  }));

  const python = process.env.QUANTUMVIS_PYTHON || 'python3';
  const result = spawnSync(python, [
    '-m', 'scripts.check_browser_simulator', file, '--cases', String(cases.length), '--states', String(states),
  ], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, timeout: 45_000 });
  if (result.error) throw new Error(`could not run ${python} (set QUANTUMVIS_PYTHON): ${result.error.message}`);
  const output = `${result.stdout}${result.stderr}`.trim();
  console.log(output);
  if (result.status !== 0) {
    throw new Error(`the python comparison failed; reproduce with QUANTUMVIS_CROSSCHECK_SEED=${seed}\n${output}`);
  }
  // an interpreter that exits 0 without comparing anything must not pass.
  expect(output).toContain(`${source} (seed ${seed}): ${cases.length} cases, ${states} states, `);
  expect(output).toMatch(/\nOK$/);
}
