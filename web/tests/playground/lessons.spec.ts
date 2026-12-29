import { expect, test, type Page } from '@playwright/test';
import { LESSONS } from '../../src/playground/lessons';
import { gateLabel } from '../../src/playground/model/circuit';
import type { Lesson } from '../../src/playground/types';

// playback animation has its own tests; here every step lands at once.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

type Amplitudes = Readonly<Record<string, number>>;
type Vector = readonly [x: number, y: number, z: number];
interface Expected {
  readonly real: Amplitudes;
  readonly bloch?: readonly Vector[];
}

const HALF = Math.SQRT1_2;
const EIGHTH = 1 / Math.sqrt(8);
// the page shows six decimals for amplitudes and three for bloch components.
const ROUNDING = 5.1e-7;
const ZERO: Vector = [0, 0, 0];

const every = (qubits: number, value: (bits: string) => number): Amplitudes => Object.fromEntries(
  Array.from({ length: 2 ** qubits }, (_, index) => index.toString(2).padStart(qubits, '0'))
    .map(bits => [bits, value(bits)]),
);
const minusAncilla = every(3, bits => (bits[0] === '1' ? -EIGHTH : EIGHTH));
const afterIterations = (marked: number, other: number) => every(3, bits => (bits === '101' ? marked : other));

// worked out by hand from the lesson text, not taken from the simulator. labels read q[n-1]…q0.
const EXPECTED: Readonly<Record<string, Expected>> = {
  'bell-one-qubit': { real: { 0: HALF, 1: HALF }, bloch: [[1, 0, 0]] },
  'bell-predict': { real: { '00': HALF, '01': HALF } },
  'bell-correlated': { real: { '00': HALF, '11': HALF } },
  'bell-product': { real: every(2, () => 0.5), bloch: [[1, 0, 0], [1, 0, 0]] },
  'bell-arrows': { real: { '00': HALF, '11': HALF }, bloch: [ZERO, ZERO] },
  'bell-four-states': { real: { '00': HALF, '11': HALF }, bloch: [ZERO, ZERO] },
  'bell-build': { real: { '00': 1 }, bloch: [[0, 0, 1], [0, 0, 1]] },
  'bell-singlet': { real: { '00': HALF, '11': HALF } },

  'ghz-extend-bell': { real: { '000': HALF, '011': HALF }, bloch: [ZERO, ZERO, [0, 0, 1]] },
  'ghz-chain-fan-out': { real: { '000': HALF, '111': HALF } },
  'ghz-bloch-zero': { real: { '000': HALF, '001': HALF }, bloch: [[1, 0, 0], [0, 0, 1], [0, 0, 1]] },
  'ghz-partial': {
    real: { '000': Math.sqrt(3) / 2, '111': 0.5 }, bloch: [[0, 0, 0.5], [0, 0, 0.5], [0, 0, 0.5]],
  },
  'ghz-trace-out': { real: { '000': HALF, '111': HALF }, bloch: [ZERO, ZERO, ZERO] },
  'ghz-w-state': {
    real: { '001': 1 / Math.sqrt(3), '010': 1 / Math.sqrt(3), '100': 1 / Math.sqrt(3) },
    bloch: [[0, 0, 1 / 3], [0, 0, 1 / 3], [0, 0, 1 / 3]],
  },
  'ghz-phase-kick': { real: { '000': HALF, '111': -HALF }, bloch: [ZERO, ZERO, ZERO] },
  'ghz-four-qubits': {
    real: { '0000': 0.5, '0011': 0.5, '1100': 0.5, '1111': 0.5 }, bloch: [ZERO, ZERO, ZERO, ZERO],
  },

  'dj-promise': { real: { '101': 1 } },
  'dj-classical': { real: { '010': 1 } },
  'dj-prepare': { real: minusAncilla },
  'dj-kickback': {
    real: every(3, bits => (bits[0] === bits[2] ? EIGHTH : -EIGHTH)),
    bloch: [[-1, 0, 0], [1, 0, 0], [-1, 0, 0]],
  },
  'dj-constant': { real: { '000': -HALF, '100': HALF } },
  'dj-balanced': { real: { '001': HALF, '101': -HALF } },
  'dj-parity': { real: { '011': HALF, '111': -HALF } },
  'dj-task': { real: minusAncilla },
  'dj-limits': {
    real: every(3, bits => (bits.endsWith('11') ? -1 : 1) * (bits[0] === '1' ? -EIGHTH : EIGHTH)),
  },

  'grover-superposition': { real: every(2, () => 0.5) },
  'grover-oracle': { real: every(2, bits => (bits === '11' ? -0.5 : 0.5)) },
  'grover-mean': { real: every(2, bits => (bits === '11' ? -0.5 : 0.5)) },
  'grover-diffusion': { real: { '11': -1 } },
  'grover-mark-another': { real: { '11': -1 } },
  'grover-three-qubits': { real: afterIterations(-EIGHTH, EIGHTH) },
  'grover-one-iteration': { real: afterIterations(-2.5 * EIGHTH, -0.5 * EIGHTH) },
  'grover-two-iterations': { real: afterIterations(11 / Math.sqrt(128), -1 / Math.sqrt(128)) },
  'grover-overshoot': { real: afterIterations(-13 / Math.sqrt(512), 7 / Math.sqrt(512)) },
  'grover-cost': { real: afterIterations(11 / Math.sqrt(128), -1 / Math.sqrt(128)) },
};

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cursor = (page: Page) => page.getByRole('slider', { name: 'Step', exact: true });
const gates = (page: Page) => page.getByRole('group', { name: /^Circuit on \d/ }).getByRole('button');
const verdict = (page: Page) => page.locator('.lp-result');
const lessonOf = (id: Lesson['id']) => LESSONS.find(lesson => lesson.id === id)!;

async function open(page: Page, query = '') {
  await page.goto(`playground/${query}`);
  await button(page, 'Show table of values').click();
}

async function openLesson(page: Page, title: string) {
  await button(page, title).click();
  await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
}

// through the step list, as a reader would.
async function goToStep(page: Page, title: string) {
  await page.locator('.lp-progress summary').click();
  await page.locator('.lp-progress').getByRole('button', { name: title }).click();
  await expect(page.getByRole('heading', { level: 3, name: title, exact: true })).toBeFocused();
}

async function expectGates(page: Page, labels: readonly string[]) {
  await expect(gates(page)).toHaveCount(labels.length);
  expect(await gates(page).evaluateAll(items => items.map(item => item.getAttribute('aria-label'))))
    .toEqual(labels.map((label, index) => `Step ${index + 1}: ${label}`));
}

interface Row { readonly bits: string; readonly re: number; readonly im: number; readonly probability: number }

async function readRows(page: Page): Promise<Row[]> {
  const cells = await page.getByRole('region', { name: 'State vector values' }).locator('tbody tr')
    .evaluateAll(rows => rows.map(row => [...row.children].map(cell => cell.textContent ?? '')));
  return cells.map(([basis, amplitude, probability]) => {
    const [, re, sign, im] = /^(−?[\d.]+) ([+−]) ([\d.]+)i$/.exec(amplitude)!;
    return {
      bits: basis.slice(1, -1),
      re: Number(re.replace('−', '-')),
      im: Number(im) * (sign === '−' ? -1 : 1),
      probability: Number(probability),
    };
  });
}

// `imag` holds the few amplitudes that are not real. a basis state left out must be zero.
async function expectState(page: Page, real: Amplitudes, imag: Amplitudes = {}) {
  const width = Object.keys(real)[0].length;
  await expect(page.getByRole('region', { name: 'State vector values' }).locator('tbody tr')).toHaveCount(2 ** width);
  await expect(async () => {
    for (const row of await readRows(page)) {
      const [re, im] = [real[row.bits] ?? 0, imag[row.bits] ?? 0];
      expect(Math.abs(row.re - re), `real part of |${row.bits}⟩: ${row.re}, expected ${re}`).toBeLessThan(ROUNDING);
      expect(Math.abs(row.im - im), `imaginary part of |${row.bits}⟩: ${row.im}, expected ${im}`).toBeLessThan(ROUNDING);
      expect(Math.abs(row.probability - (re * re + im * im)), `probability of |${row.bits}⟩`).toBeLessThan(ROUNDING);
    }
  }).toPass({ timeout: 3000, intervals: [50] });
}

async function expectBloch(page: Page, vectors: readonly Vector[]) {
  const spheres = page.getByRole('img', { name: /^Bloch sphere for q/ });
  await expect(spheres).toHaveCount(vectors.length);
  for (const [qubit, vector] of vectors.entries()) {
    const [x, y, z] = vector.map(value => value.toFixed(3).replace('-', '−'));
    await expect(spheres.nth(qubit)).toHaveAccessibleName(new RegExp(
      `^Bloch sphere for q${qubit}: x ${x}, y ${y}, z ${z}, length ${Math.hypot(...vector).toFixed(3)}`));
  }
}

async function probabilityOf(page: Page, matches: (bits: string) => boolean): Promise<number> {
  return (await readRows(page)).filter(row => matches(row.bits)).reduce((sum, row) => sum + row.probability, 0);
}

async function place(page: Page, gate: string, step: number, qubit: number) {
  await button(page, `${gate} gate`).click();
  await button(page, `Place ${gate} on q${qubit} as step ${step}`).click();
}

async function removeStep(page: Page, step: number) {
  await gates(page).nth(step - 1).focus();
  await page.keyboard.press('Delete');
}

async function expectVerdict(page: Page, message: string | RegExp) {
  await button(page, 'Check').click();
  await expect(verdict(page)).toContainText(message);
}

const VALID_VARIATION = 'It is not the sample solution, and it is just as valid.';

for (const [position, lesson] of LESSONS.entries()) {
  test(`${lesson.title}: every step loads its circuit and shows the state it describes`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await open(page);
    await openLesson(page, lesson.title);

    for (const [index, step] of lesson.steps.entries()) {
      await test.step(step.id, async () => {
        await expect(page.getByRole('heading', { level: 3, name: step.title, exact: true })).toBeFocused();
        await expect(page.locator('.lp-progress summary')).toContainText(`Step ${index + 1} of ${lesson.steps.length}`);
        await expectGates(page, step.circuit.operations.map(gateLabel));
        await expect(cursor(page)).toHaveValue(String(step.cursor));
        const expected = EXPECTED[step.id];
        expect(expected, `no expected state for ${step.id}`).toBeDefined();
        await expectState(page, expected.real);
        if (expected.bloch) await expectBloch(page, expected.bloch);

        await expect(button(page, 'Check')).toHaveCount(step.task ? 1 : 0);
        if (step.task) {
          await expectVerdict(page, 'This is still the circuit the step started with. Edit it, then check again.');
          await expect(verdict(page)).not.toContainText('Correct');
          await button(page, 'Show solution').click();
          await expect(verdict(page)).toContainText('The sample solution is in the editor.');
          await expectGates(page, step.task.solution.operations.map(gateLabel));
          await expect(cursor(page)).toHaveValue(String(step.task.solution.operations.length));
          await expectVerdict(page, /^Correct\. The circuit meets the goal with \d+ operations?\.$/);
        }
        if (index < lesson.steps.length - 1) await button(page, 'Next').click();
      });
    }

    await expect(button(page, 'Next')).toHaveCount(0);
    const following = LESSONS[position + 1];
    if (following) {
      await button(page, `Next lesson: ${following.title}`).click();
      await expect(page.getByRole('heading', { level: 2, name: following.title })).toBeVisible();
      await expect(page.getByRole('heading', { level: 3, name: following.steps[0].title, exact: true })).toBeFocused();
      await expectState(page, EXPECTED[following.steps[0].id].real);
    } else {
      await button(page, 'Back to all lessons').click();
      await expect(button(page, lesson.title)).toBeFocused();
    }
    expect(errors).toEqual([]);
  });
}

test('Bell states: both tasks can be solved by hand', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Bell states');
  await goToStep(page, 'Build a Bell state');
  await place(page, 'H', 1, 0);
  // an equal superposition of 00 and 01 is not a bell state.
  await expectVerdict(page, 'Not yet.');
  await place(page, 'CX', 2, 1);
  await expect(verdict(page)).toBeEmpty();
  await expectGates(page, ['H on q0', 'CX q0 → q1']);
  await expectState(page, { '00': HALF, '11': HALF });
  await expectVerdict(page, /^Correct\. The circuit meets the goal with 2 operations\.$/);

  // the check names the operation that already met the goal.
  await place(page, 'X', 3, 1);
  await expect(verdict(page)).toBeEmpty();
  await expectVerdict(page, 'Stopping after operation 2 would meet the goal');

  await goToStep(page, 'Make the fourth one');
  await place(page, 'X', 3, 0);
  await expectState(page, { '01': HALF, '10': HALF });
  await expectVerdict(page, 'Not yet.');
  // z after x gives minus the usual singlet, a global phase away.
  await place(page, 'Z', 4, 0);
  await expectState(page, { '01': -HALF, '10': HALF });
  await expectVerdict(page, /^Correct\. The circuit meets the goal with 4 operations\./);
  await expect(verdict(page)).toContainText(VALID_VARIATION);
});

test('Bell states: the four states appear in the order the text gives', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Bell states');
  await goToStep(page, 'Four Bell states');
  const states: readonly Amplitudes[] = [
    { '00': HALF, '11': -HALF }, { '00': HALF, '11': HALF }, { '01': HALF, '10': HALF },
  ];
  for (const state of states) {
    await button(page, 'Next step').click();
    await expectState(page, state);
    await expectBloch(page, [ZERO, ZERO]);
  }
});

test('GHZ states: all three tasks can be solved by hand', async ({ page }) => {
  await open(page);
  await openLesson(page, 'GHZ states');
  await place(page, 'CX', 3, 2);
  await expectState(page, { '000': HALF, '111': HALF });
  await expectBloch(page, [ZERO, ZERO, ZERO]);
  await expectVerdict(page, 'Correct.');

  await goToStep(page, 'A phase that belongs to no single qubit');
  await removeStep(page, 4);
  await expectState(page, { '000': HALF, '111': HALF });
  await expectVerdict(page, 'Not yet.');
  await place(page, 'S', 4, 0);
  await expectState(page, { '000': HALF, '111': 0 }, { '111': HALF });
  await expectVerdict(page, /^Correct\./);
  // rz(π/2) reaches the same state up to a global phase of −π/4.
  await removeStep(page, 4);
  await place(page, 'RZ', 4, 2);
  await expectState(page, { '000': 0.5, '111': 0.5 }, { '000': -0.5, '111': 0.5 });
  await expectVerdict(page, /^Correct\./);

  await goToStep(page, 'Four qubits, and a trap');
  await removeStep(page, 3);
  await place(page, 'CX', 3, 2);
  await button(page, 'To end').click();
  await expectState(page, { '0000': HALF, '1111': HALF });
  await expectVerdict(page, /^Correct\./);
});

test('Deutsch-Jozsa: one query separates constant from balanced', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Deutsch-Jozsa');
  const inputsRead = (inputs: string) => probabilityOf(page, bits => bits.endsWith(inputs));
  const outcomes = [
    ['Constant oracles read 00', '00'],
    ['Balanced oracles never read 00', '01'],
    ['The other balanced functions', '11'],
  ] as const;
  for (const [title, reading] of outcomes) {
    await goToStep(page, title);
    for (const inputs of ['00', '01', '10', '11']) {
      await expect.poll(() => inputsRead(inputs), `${title}: inputs ${inputs}`)
        .toBeCloseTo(inputs === reading ? 1 : 0, 5);
    }
  }
  // without the promise the reading settles nothing.
  await goToStep(page, 'What the result does and does not show');
  await expect.poll(() => inputsRead('00')).toBeCloseTo(0.25, 5);
});

test('Deutsch-Jozsa: the check tells the oracle from its complement', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Deutsch-Jozsa');
  await goToStep(page, 'Build a balanced oracle');
  await place(page, 'CX', 5, 2);
  await expectGates(page, ['X on q2', 'H on q2', 'H on q0', 'H on q1', 'CX q1 → q2', 'H on q0', 'H on q1']);
  await place(page, 'CX', 6, 2);
  await page.getByLabel('Control', { exact: true }).selectOption('q0');
  await button(page, 'To end').click();
  // the parity oracle already reads 11, but it returns 0 for equal bits.
  await expectState(page, { '011': HALF, '111': -HALF });
  await expectVerdict(page, 'Not yet.');
  await place(page, 'X', 7, 2);
  await button(page, 'To end').click();
  await expectState(page, { '011': -HALF, '111': HALF });
  await expectVerdict(page, /^Correct\. The circuit meets the goal with 9 operations\./);
});

test('Grover search: the oracle for |01⟩ can be built by hand', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Grover search');
  await goToStep(page, 'Mark a different item');
  // h h cz …: one x before the first cz, one after it.
  await place(page, 'X', 3, 1);
  await expectVerdict(page, 'Not yet.');
  await place(page, 'X', 5, 1);
  await expectGates(page, [
    'H on q0', 'H on q1', 'X on q1', 'CZ q0, q1', 'X on q1',
    'H on q0', 'H on q1', 'X on q0', 'X on q1', 'CZ q0, q1', 'X on q0', 'X on q1', 'H on q0', 'H on q1',
  ]);
  await button(page, 'To end').click();
  await expectState(page, { '01': -1 });
  await expectVerdict(page, /^Correct\. The circuit meets the goal with 14 operations\.$/);
});

test('Grover search: preparing |01⟩ without searching is not accepted', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Grover search');
  await goToStep(page, 'Mark a different item');
  await button(page, 'Clear').click();
  await place(page, 'X', 1, 0);
  await expectState(page, { '01': 1 });
  await expectVerdict(page, 'Not yet.');
});

test('Grover search: success rises, peaks after two iterations, then falls', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Grover search');
  const marked = () => probabilityOf(page, bits => bits === '101');
  const claims = [
    ['One iteration is not enough', '= 0.78125', 0.78125],
    ['Repeat the iteration', '= 0.9453125', 0.9453125],
    ['A third iteration makes it worse', '= 0.330078125', 0.330078125],
  ] as const;
  for (const [title, text, value] of claims) {
    await goToStep(page, title);
    await expect(page.locator('.lp-body')).toContainText(text);
    await expect.poll(async () => Math.abs(await marked() - value), title).toBeLessThan(ROUNDING);
  }
});

test('hints stay closed until asked for, and again after leaving the step', async ({ page }) => {
  await open(page);
  await openLesson(page, 'GHZ states');
  const hint = page.getByText('Use a CX with target q2.');
  await expect(hint).toBeHidden();
  await page.getByText('Hint', { exact: true }).click();
  await expect(hint).toBeVisible();
  await button(page, 'Next').click();
  await button(page, 'Back').click();
  await expect(page.getByRole('heading', { level: 3, name: 'From two qubits to three' })).toBeFocused();
  await expect(hint).toBeHidden();
});

test('the step list marks the current step and its tasks, and works from the keyboard', async ({ page }) => {
  await open(page);
  await openLesson(page, 'GHZ states');
  const list = page.locator('.lp-progress');
  await expect(button(page, 'Back')).toBeDisabled();
  await list.locator('summary').focus();
  await page.keyboard.press('Enter');
  const items = list.getByRole('listitem');
  await expect(items).toHaveCount(lessonOf('ghz').steps.length);
  await expect(items.filter({ hasText: '(task)' })).toHaveCount(3);
  await expect(list.locator('[aria-current="step"]')).toHaveText(/From two qubits to three/);
  await items.getByRole('button', { name: 'Partly entangled' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 3, name: 'Partly entangled' })).toBeFocused();
  await expect(items.first()).toBeHidden();
  await list.locator('summary').click();
  await expect(list.locator('[aria-current="step"]')).toHaveText(/Partly entangled/);
});

const OWN = '?c=1.3.RY1~0.7_CZ0-2_T2';
const OWN_GATES = ['RY(0.7000) on q1', 'CZ q0, q2', 'T on q2'];

test('undo brings back the circuit that was open before a lesson', async ({ page }) => {
  await open(page, OWN);
  const before = await readRows(page);
  await openLesson(page, 'Bell states');
  await expectGates(page, ['H on q0']);
  await button(page, 'Undo').click();
  await expectGates(page, OWN_GATES);
  await expect(button(page, 'Undo')).toHaveAttribute('aria-disabled', 'true');
  await expect.poll(() => readRows(page)).toEqual(before);
  // the lesson is still open, and can put its own circuit back.
  await button(page, 'Reload circuit').click();
  await expectGates(page, ['H on q0']);
});

test('leaving an edited step says so, and undo returns the edit', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Bell states');
  await place(page, 'T', 2, 0);
  await button(page, 'Next').click();
  const notice = page.getByText('This step loaded its own circuit. Undo brings back your edited one.');
  await expect(notice).toBeVisible();
  await button(page, 'Undo').click();
  await expectGates(page, ['H on q0', 'T on q0']);
  await expect(notice).toHaveCount(0);
});

test('undo after showing the solution returns the attempt', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Bell states');
  await goToStep(page, 'Build a Bell state');
  await place(page, 'H', 1, 1);
  await button(page, 'Show solution').click();
  await expectGates(page, ['H on q0', 'CX q0 → q1']);
  await button(page, 'Undo').click();
  await expectGates(page, ['H on q1']);
  await expect(verdict(page)).toBeEmpty();
  // control and target the other way round is just as good.
  await place(page, 'CX', 2, 0);
  await expectGates(page, ['H on q1', 'CX q1 → q0']);
  await expectVerdict(page, VALID_VARIATION);
});

test('closing a lesson keeps the circuit and returns focus to the list', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Deutsch-Jozsa');
  await button(page, 'Next').click();
  await place(page, 'H', 3, 1);
  await button(page, 'All lessons').click();
  await expect(page.getByRole('heading', { level: 2, name: 'Guided lessons' })).toBeVisible();
  await expect(button(page, 'Deutsch-Jozsa')).toBeFocused();
  await expectGates(page, ['X on q1', 'CX q0 → q2', 'H on q1']);
  for (const lesson of LESSONS) await expect(button(page, lesson.title)).toBeVisible();
  // a lesson reopens at its first step.
  await openLesson(page, 'Deutsch-Jozsa');
  await expect(page.getByRole('heading', { level: 3, name: 'A function with a promise' })).toBeFocused();
});

test('in one column, each step starts with its heading in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await open(page);
  const heading = (name: string) => page.getByRole('heading', { level: 3, name, exact: true });
  await openLesson(page, 'Bell states');
  await expect(heading('Start with one qubit')).toBeInViewport({ ratio: 1 });
  await button(page, 'Next').click();
  await expect(heading('Predict the next gate')).toBeFocused();
  await expect(heading('Predict the next gate')).toBeInViewport({ ratio: 1 });
  await button(page, 'All lessons').click();
  await expect(button(page, 'Bell states')).toBeFocused();
  await expect(button(page, 'Bell states')).toBeInViewport();
});

test('Grover search: an x left in the oracle finds |01⟩, and the task says why it is refused', async ({ page }) => {
  await open(page);
  await openLesson(page, 'Grover search');
  await goToStep(page, 'Mark a different item');
  await expect(page.locator('.lp-task')).toContainText('The check looks at the oracle itself');
  await place(page, 'X', 4, 1);
  await button(page, 'To end').click();
  await expectState(page, { '01': -1 });
  await expectVerdict(page, 'compare it with everything the task asks for');
});

// whole button on screen and nothing drawn over it.
const uncovered = (page: Page, selector: string) => page.locator(selector).evaluate(element => {
  const box = element.getBoundingClientRect();
  const x = (box.left + box.right) / 2;
  return [box.top + 2, box.bottom - 2].every(y => element.contains(document.elementFromPoint(x, y)));
});

for (const [width, height] of [[1280, 800], [1366, 768], [1440, 900], [1280, 640], [768, 1024], [390, 844], [360, 640]] as const) {
  test(`the button that moves on is whole on every step at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('playground/');
    await openLesson(page, 'Bell states');
    for (const [position, lesson] of LESSONS.entries()) {
      for (const [index, step] of lesson.steps.entries()) {
        await expect(page.getByRole('heading', { level: 3, name: step.title, exact: true })).toBeFocused();
        expect(await uncovered(page, '.lp-nav .lp-primary'), step.id).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), step.id).toBe(true);
        const last = index === lesson.steps.length - 1;
        if (last && position === LESSONS.length - 1) return;
        await button(page, last ? `Next lesson: ${LESSONS[position + 1].title}` : 'Next').click();
      }
    }
  });
}

test('on a phone, a step leads to the view it names and on to the next step', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('playground/');
  await openLesson(page, 'Bell states');
  const heading = (name: string) => page.getByRole('heading', { level: 3, name, exact: true });
  const views = [
    ['Look at the Bloch spheres', page.locator('.bs-panel')],
    ['Look at the circuit', page.getByRole('group', { name: 'Circuit builder' })],
    ['Look at the amplitudes', page.getByRole('region', { name: 'State vector amplitudes' })],
  ] as const;
  for (const [index, [name, view]] of views.entries()) {
    await button(page, name).click();
    await expect(view).toBeFocused();
    await expect(view).toBeInViewport();
    const top = (await view.boundingBox())!.y;
    const bar = (await page.locator('.pg-playback').boundingBox())!;
    expect(top).toBeGreaterThanOrEqual(index === 1 ? 0 : bar.y + bar.height);
    expect(top).toBeLessThan(400);
    // the lesson text is one press away, and so is the next step.
    await button(page, 'Step text').click();
    await expect(heading(lessonOf('bell').steps[index].title)).toBeInViewport({ ratio: 1 });
    await button(page, name).click();
    await button(page, 'Next').click();
    await expect(heading(lessonOf('bell').steps[index + 1].title)).toBeFocused();
    await expect(heading(lessonOf('bell').steps[index + 1].title)).toBeInViewport({ ratio: 1 });
  }
});

test('on a phone, the page can scroll its footer clear of the step buttons', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('playground/');
  await openLesson(page, 'Bell states');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const footer = (await page.locator('.pg-page > footer').boundingBox())!;
  expect(footer.y + footer.height).toBeLessThanOrEqual((await page.locator('.lp-nav').boundingBox())!.y);
});

test('the empty gate card gives its room to an open lesson and returns with a gate', async ({ page }) => {
  await open(page);
  const card = page.getByRole('heading', { level: 3, name: 'Gate details' });
  await expect(card).toBeVisible();
  await openLesson(page, 'Bell states');
  await expect(card).toBeHidden();
  await gates(page).first().click();
  await expect(page.locator('.pg-side .gi')).toBeVisible();
  expect(await uncovered(page, '.lp-nav .lp-primary')).toBe(true);
  await button(page, 'All lessons').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.pg-side .gi')).toBeVisible();
});

// inside the part of the lesson that shows, with nothing drawn over the middle of either edge.
const taskShows = (page: Page) => page.evaluate(() => ['.lp-task > p', '.lp-task .lp-primary'].every(selector => {
  const element = document.querySelector(selector)!;
  const box = element.getBoundingClientRect();
  const x = box.left + 20;
  return [box.top + 2, box.bottom - 2].every(y => element.contains(document.elementFromPoint(x, y)));
}));

async function dropOnBoard(page: Page, gate: string) {
  await page.locator(`[data-gate="${gate}"]`).hover();
  await page.mouse.down();
  const field = (await page.locator('.cb-field').boundingBox())!;
  await page.mouse.move(field.x + 40, field.y + 26, { steps: 4 });
  await page.mouse.up();
}

for (const [width, height] of [[1280, 800], [1280, 900], [1440, 900]] as const) {
  test(`a task and its check stay in view while gates are edited at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('playground/');
    for (const lesson of LESSONS.filter(item => item.steps.some(step => step.task))) {
      await openLesson(page, lesson.title);
      for (const [index, step] of lesson.steps.entries()) {
        if (!step.task) continue;
        if (index > 0) await goToStep(page, step.title);
        await page.locator('.lp-hint').scrollIntoViewIfNeeded();
        await button(page, 'Check').scrollIntoViewIfNeeded();
        await expect.poll(() => taskShows(page), step.id).toBe(true);
        // rotations have the tallest card.
        for (const gate of ['H', 'RX']) {
          await dropOnBoard(page, gate);
          await expect(page.locator('.pg-gate h3')).toContainText(gate);
          await expect.poll(() => taskShows(page), `${step.id}, ${gate} added`).toBe(true);
          await expect(gates(page).first()).toBeFocused();
        }
        await button(page, 'π/4').click();
        await button(page, 'Show matrix').click();
        await expect.poll(() => taskShows(page), `${step.id}, matrix open`).toBe(true);
        // the answer is read without scrolling, and the next edit shows the task whole again.
        await button(page, 'Check').click();
        await expect(verdict(page).locator('p')).toBeInViewport({ ratio: 1 });
        await button(page, 'π/2').click();
        await expect.poll(() => taskShows(page), `${step.id}, edited after a check`).toBe(true);
        await button(page, 'Hide matrix').click();
        await button(page, 'Done').click();
      }
      await button(page, 'All lessons').click();
    }
  });
}

test('lesson text being read stays put when a gate is added', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('playground/');
  await openLesson(page, 'GHZ states');
  await goToStep(page, lessonOf('ghz').steps.find(step => step.task)!.title);
  const top = async () => (await page.locator('.lp-step-title').boundingBox())!.y;
  const before = await top();
  await dropOnBoard(page, 'RX');
  await expect(page.locator('.pg-side .gi')).toBeVisible();
  expect(await top()).toBe(before);
});
