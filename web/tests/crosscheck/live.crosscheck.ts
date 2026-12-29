import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { LESSONS } from '../../src/playground/lessons';
import { PRESETS } from '../../src/playground/model/presets';
import { buildShareUrl } from '../../src/playground/model/share';
import type { Circuit } from '../../src/playground/types';
import { pageCases, readSeed, simulatorCases, siteCases, type CrosscheckCase } from './cases';
import { compareWithPython, type CaseStates } from './python';
import { simulateCases } from './simulate';

const seed = readSeed();

test('covers the default circuit, every preset, and every lesson circuit', () => {
  const ids = siteCases().map(item => item.id);
  const steps = LESSONS.flatMap(lesson => lesson.steps);
  const tasks = steps.filter(step => step.task);
  expect(LESSONS.map(lesson => lesson.id)).toEqual(['bell', 'ghz', 'deutsch-jozsa', 'grover']);
  expect(LESSONS.every(lesson => lesson.steps.some(step => step.task))).toBe(true);
  expect(PRESETS.length).toBeGreaterThan(0);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toHaveLength(1 + PRESETS.length + steps.length + tasks.length);
  // one circuit per qubit count, up to the editor limit.
  const random = pageCases(seed).filter(item => item.id.startsWith('random/'));
  expect(random.map(item => item.circuit.numQubits)).toEqual([1, 2, 3, 4, 5, 6]);
});

test('simulator in node matches the python cpu backend', () => {
  const cases = simulatorCases(seed);
  compareWithPython('states', 'node', seed, cases, JSON.parse(simulateCases(cases)) as CaseStates[]);
});

async function bundleSimulator(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      write: false,
      lib: {
        entry: fileURLToPath(new URL('./simulate.ts', import.meta.url)), formats: ['iife'], name: 'crosscheck',
      },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  const chunks = outputs.flatMap(output => ('output' in output ? output.output : []))
    .flatMap(item => (item.type === 'chunk' ? [item.code] : []));
  expect(chunks).toHaveLength(1);
  return chunks[0];
}

test('simulator in chromium matches the python cpu backend', async ({ page, browser }) => {
  const cases = simulatorCases(seed);
  await page.addScriptTag({ content: await bundleSimulator() });
  const json = await page.evaluate(input => {
    const { crosscheck } = globalThis as unknown as {
      crosscheck: { simulateCases(cases: readonly CrosscheckCase[]): string };
    };
    return crosscheck.simulateCases(input);
  }, cases);
  compareWithPython('states', `chromium ${browser.version()}`, seed, cases, JSON.parse(json) as CaseStates[]);
});

// waits for the step to appear, then reads the same committed render, so step and values belong together.
const readStep = (page: Page, count: string) => page.evaluate(async wanted => {
  const text = (element: Element | null | undefined) => element?.textContent ?? '';
  const shown = () => text(document.querySelector('.pc-count'));
  const deadline = performance.now() + 5_000;
  while (shown() !== wanted) {
    if (performance.now() > deadline) throw new Error(`expected "${wanted}", the page shows "${shown()}"`);
    await new Promise(requestAnimationFrame);
  }
  const table = document.querySelector('.av-table');
  return {
    rows: Array.from(table?.querySelectorAll('tbody tr') ?? [], row => Array.from(row.children, text)),
    total: text(table?.querySelector('tfoot td')),
    bloch: Array.from(document.querySelectorAll('[aria-label^="Bloch sphere for "]'),
      sphere => sphere.getAttribute('aria-label')),
  };
}, count);

async function readEveryStep(page: Page, circuit: Circuit): Promise<CaseStates['states']> {
  const last = circuit.operations.length;
  const url = new URL('playground/', test.info().project.use.baseURL);
  // opens at the last step, then scrubs back to 0.
  await page.goto(buildShareUrl(url.href, circuit));
  await page.getByRole('button', { name: 'Show table of values' }).click();
  await page.getByRole('slider', { name: 'Step', exact: true }).focus();
  const states = [];
  for (let step = last; step >= 0; step -= 1) {
    if (step < last) await page.keyboard.press('ArrowLeft');
    states.push({ step, ...await readStep(page, `Step ${step} of ${last}`) });
  }
  return states.reverse();
}

// two halves, so both workers have browser work.
for (const half of [0, 1]) {
  test(`values shown on the production page match the python cpu backend, half ${half + 1}`, async ({ page }) => {
    const cases = pageCases(seed).filter((_, index) => index % 2 === half);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const results: CaseStates[] = [];
    for (const { id, circuit } of cases) results.push({ id, states: await readEveryStep(page, circuit) });
    expect(errors).toEqual([]);
    compareWithPython('page', `playground page, half ${half + 1}`, seed, cases, results);
  });
}
