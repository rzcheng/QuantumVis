import { expect, test, type Locator, type Page } from '@playwright/test';
import { matrixOf } from '../../src/playground/sim/simulator';
import type { SingleGateName } from '../../src/playground/types';

test.use({ contextOptions: { reducedMotion: 'reduce' } });

type Complex = readonly [number, number];
const { PI, SQRT1_2 } = Math;
// the table prints six decimals.
const PRINTED = 0.51e-6;

const number = (text: string) => Number(text.replace('−', '-'));
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const inspector = (page: Page) => page.locator('.gi');
const heading = (page: Page) => inspector(page).getByRole('heading');
const angleField = (page: Page) => page.getByLabel('Angle θ');
const slider = (page: Page) => page.getByRole('slider', { name: 'Angle slider' });
const gates = (page: Page) => page.locator('[data-gate-index]');
const notice = (page: Page) => page.locator('.wt-notice');

async function open(page: Page, circuit: string, selected?: number) {
  // a refused clipboard makes the share control show its exact link in a field.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  });
  await page.goto(`playground/?c=1.${circuit}`);
  if (selected !== undefined) await choose(page, selected);
}

async function choose(page: Page, index: number) {
  await page.locator(`[data-gate-index="${index}"]`).click();
  await expect(inspector(page)).toContainText(`Gate ${index + 1} of`);
}

// the whole circuit with every angle at full precision.
async function sharedCircuit(page: Page): Promise<string> {
  await button(page, 'Share').click();
  await button(page, 'Copy link').click();
  const link = await page.getByLabel('Circuit link').inputValue();
  await page.keyboard.press('Escape');
  return new URL(link).searchParams.get('c')!.replace(/^1\./, '');
}

async function expectBlocked(control: Locator, blocked: boolean) {
  await expect(control).toHaveAttribute('aria-disabled', String(blocked));
}

async function expectState(page: Page, expected: readonly Complex[]) {
  const toggle = button(page, 'Show table of values');
  if (await toggle.count() > 0) await toggle.click();
  const cells = page.getByRole('region', { name: 'State vector values' }).locator('tbody .av-complex');
  await expect(async () => {
    const shown = (await cells.allTextContents()).map(text => {
      const [re, sign, im] = text.split(' ');
      return [number(re), number(`${sign === '−' ? '-' : ''}${im.replace('i', '')}`)] as const;
    });
    expect(shown).toHaveLength(expected.length);
    expected.forEach(([re, im], index) => {
      expect(Math.abs(shown[index][0] - re), `real ${index}`).toBeLessThanOrEqual(PRINTED);
      expect(Math.abs(shown[index][1] - im), `imaginary ${index}`).toBeLessThanOrEqual(PRINTED);
    });
  }).toPass({ timeout: 5000, intervals: [20, 50, 100] });
}

const rxOnZero = (angle: number): readonly Complex[] => [[Math.cos(angle / 2), 0], [0, -Math.sin(angle / 2)]];

// slider positions are multiples of π/48 across a track inset by half the thumb.
async function drag(page: Page, multiplesOfPi: readonly number[]) {
  const box = (await slider(page).boundingBox())!;
  const at = (value: number) => box.x + 8 + (box.width - 16) * (value + 2) / 4;
  const y = box.y + box.height / 2;
  await page.mouse.move(at(multiplesOfPi[0]), y);
  await page.mouse.down();
  for (const value of multiplesOfPi.slice(1)) {
    await page.mouse.move(at(value), y);
    await expect(slider(page)).toHaveValue(String(Math.round(value * 48)));
  }
  await page.mouse.up();
}

test('one slider drag is one undo entry and a second drag is another', async ({ page }) => {
  await open(page, '1.RX0~0.5', 0);
  await drag(page, [0.25, 0.5, 0.75, 1]);
  await expect(angleField(page)).toHaveValue('π');
  await expectState(page, rxOnZero(PI));
  await drag(page, [1, 0.5, -0.5]);
  await expect(angleField(page)).toHaveValue('−π/2');
  await expectState(page, rxOnZero(-PI / 2));

  await button(page, 'Undo').click();
  await expect(angleField(page)).toHaveValue('π');
  await expectBlocked(button(page, 'Undo'), false);
  await button(page, 'Undo').click();
  await expect(angleField(page)).toHaveValue('0.5000');
  await expectBlocked(button(page, 'Undo'), true);
  await button(page, 'Redo').click();
  await expect(angleField(page)).toHaveValue('π');
  await button(page, 'Redo').click();
  await expect(angleField(page)).toHaveValue('−π/2');
  await expectBlocked(button(page, 'Redo'), true);
});

test('a drag that returns to its start leaves nothing to undo', async ({ page }) => {
  await open(page, `1.RX0~${PI / 2}`, 0);
  await drag(page, [0.5, 1, 1.5, 0.5]);
  await expect(angleField(page)).toHaveValue('π/2');
  await expectBlocked(button(page, 'Undo'), true);
});

test('arrow keys on the slider share an undo entry until it loses focus', async ({ page }) => {
  await open(page, '1.RX0~0', 0);
  await slider(page).focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowRight');
  await expect(angleField(page)).toHaveValue('π/16');
  await angleField(page).focus();
  await slider(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(angleField(page)).toHaveValue('π/12');
  await button(page, 'Undo').click();
  await expect(angleField(page)).toHaveValue('π/16');
  await button(page, 'Undo').click();
  await expect(angleField(page)).toHaveValue('0');
  await expectBlocked(button(page, 'Undo'), true);
});

test('typed angles set the gate to the exact value', async ({ page }) => {
  await open(page, '1.RX0~0.5', 0);
  const cases: readonly [string, number, string][] = [
    ['pi/3', PI / 3, 'π/3'],
    ['-3π/4', -3 * PI / 4, '−3π/4'],
    ['−2*pi', -2 * PI, '−2π'],
    [' 0.123456789 ', 0.123456789, '0.1235'],
    ['1e6', 1e6, '1000000.0000'],
  ];
  for (const [text, angle, shown] of cases) {
    await angleField(page).fill(text);
    await angleField(page).press('Enter');
    await expect(angleField(page)).toHaveValue(shown);
    await expect(heading(page)).toHaveText(`RX(${shown}) on q0`);
    await expectState(page, rxOnZero(angle));
    expect(await sharedCircuit(page)).toBe(`1.RX0~${angle}`);
  }
  await expect(inspector(page)).toContainText('beyond the slider');
  for (const [, , shown] of cases.slice(0, -1).reverse()) {
    await button(page, 'Undo').click();
    await expect(angleField(page)).toHaveValue(shown);
  }
});

test('text that is not a finite angle is refused and leaves the gate alone', async ({ page }) => {
  await open(page, '1.RX0~0.123456789', 0);
  for (const text of ['garbage', '', '   ', 'pi/0', '1e999', '--1', 'NaN', '1,5', '1+1']) {
    await angleField(page).fill(text);
    await angleField(page).press('Enter');
    await expect(inspector(page).getByRole('alert')).toContainText('The gate still uses 0.1235.');
    await expect(angleField(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(angleField(page)).toHaveValue(text);
    await expect(heading(page)).toHaveText('RX(0.1235) on q0');
    await angleField(page).press('Escape');
    await expect(angleField(page)).toHaveValue('0.1235');
    await expect(inspector(page).getByRole('alert')).toHaveCount(0);
  }
  await expectBlocked(button(page, 'Undo'), true);
  expect(await sharedCircuit(page)).toBe('1.RX0~0.123456789');
});

test('visiting the angle controls without an edit keeps the full-precision angle', async ({ page }) => {
  await open(page, '1.RX0~0.123456789', 0);
  await angleField(page).focus();
  await angleField(page).press('Enter');
  // typed back to the rounded text it started as.
  await angleField(page).press('End');
  await angleField(page).press('Backspace');
  await page.keyboard.type('5');
  await expect(angleField(page)).toHaveValue('0.1235');
  await angleField(page).blur();
  // a press on the thumb, which can only sit near this angle.
  const box = (await slider(page).boundingBox())!;
  await page.mouse.click(box.x + 8 + (box.width - 16) * (2 / 48 + 2) / 4, box.y + box.height / 2);
  await expect(slider(page)).toBeFocused();
  await expectBlocked(button(page, 'Undo'), true);
  expect(await sharedCircuit(page)).toBe('1.RX0~0.123456789');
});

test('control, target and swap change which qubits the gate couples', async ({ page }) => {
  const r = SQRT1_2;
  const on = (...indices: number[]): Complex[] =>
    Array.from({ length: 8 }, (_, index) => [indices.includes(index) ? r : 0, 0]);
  await open(page, '3.H0_CX0-1', 1);
  const control = page.getByLabel('Control', { exact: true });
  const target = page.getByLabel('Target', { exact: true });
  await expectState(page, on(0, 3));

  await target.selectOption('2');
  await expect(heading(page)).toHaveText('CX q0 → q2');
  await expectState(page, on(0, 5));
  await button(page, 'Swap control q0 and target q2').click();
  await expect(heading(page)).toHaveText('CX q2 → q0');
  await expectState(page, on(0, 1));
  // choosing the control as the target exchanges the roles.
  await target.selectOption('2');
  await expect(heading(page)).toHaveText('CX q0 → q2');
  await expectState(page, on(0, 5));
  await expect(control.locator('option')).toHaveText(['q0', 'q1']);
  await control.selectOption('1');
  await expect(heading(page)).toHaveText('CX q1 → q2');
  await expectState(page, on(0, 1));

  for (const label of ['CX q0 → q2', 'CX q2 → q0', 'CX q0 → q2', 'CX q0 → q1']) {
    await button(page, 'Undo').click();
    await expect(heading(page)).toHaveText(label);
  }
  await expectBlocked(button(page, 'Undo'), true);
});

test('swapping a cz changes its label but not the state', async ({ page }) => {
  const state: Complex[] = [[0.5, 0], [0.5, 0], [0.5, 0], [-0.5, 0]];
  await open(page, '2.H0_H1_CZ0-1', 2);
  await expectState(page, state);
  await button(page, 'Swap control q0 and target q1').click();
  await expect(heading(page)).toHaveText('CZ q1, q0');
  await expectState(page, state);
});

test('the target of a single-qubit gate moves its effect', async ({ page }) => {
  await open(page, '2.RX0~1', 0);
  await page.getByLabel('Target', { exact: true }).selectOption('1');
  await expect(heading(page)).toHaveText('RX(1.0000) on q1');
  const [zero, one] = rxOnZero(1);
  await expectState(page, [zero, [0, 0], one, [0, 0]]);
});

const I: Complex = [0, 1];
const MINUS_I: Complex = [0, -1];
const ONE: Complex = [1, 0];
const MINUS: Complex = [-1, 0];
const ZERO: Complex = [0, 0];
const polar = (phase: number): Complex => [Math.cos(phase), Math.sin(phase)];
const real = (value: number): Complex => [value, 0];
const imaginary = (value: number): Complex => [0, value];

const X = [ZERO, ONE, ONE, ZERO];
const Z = [ONE, ZERO, ZERO, MINUS];
const FIXED: readonly [SingleGateName, readonly Complex[]][] = [
  ['X', X], ['Y', [ZERO, MINUS_I, I, ZERO]], ['Z', Z],
  ['H', [real(SQRT1_2), real(SQRT1_2), real(SQRT1_2), real(-SQRT1_2)]],
  ['S', [ONE, ZERO, ZERO, I]], ['T', [ONE, ZERO, ZERO, polar(PI / 4)]],
];
const rotations = (angle: number): readonly [SingleGateName, readonly Complex[]][] => {
  const c = Math.cos(angle / 2);
  const s = Math.sin(angle / 2);
  return [
    ['RX', [real(c), imaginary(-s), imaginary(-s), real(c)]],
    ['RY', [real(c), real(-s), real(s), real(c)]],
    ['RZ', [polar(-angle / 2), ZERO, ZERO, polar(angle / 2)]],
  ];
};

// reads one printed entry back as a number, with the error its rounding allows.
function readEntry(text: string): { value: Complex; tolerance: number } {
  const tolerance = /\d\.\d/.test(text) ? 0.51e-4 : 1e-12;
  const sign = text.includes('−') ? -1 : 1;
  const plain = text.replace('−', '');
  const power = /^e to the power i(.+)$/.exec(plain);
  if (power) {
    const fraction = /^(\d*)π(?:\/(\d+))?$/.exec(power[1]);
    const phase = fraction ? Number(fraction[1] || 1) * PI / Number(fraction[2] || 1) : Number(power[1]);
    return { value: polar(sign * phase), tolerance };
  }
  const [top, bottom] = plain.split('/');
  const size = Number(top.replace('i', '') || 1) * (bottom === '√2' ? SQRT1_2 : 1);
  return { value: plain.includes('i') ? imaginary(sign * size) : real(sign * size), tolerance };
}

async function expectMatrix(page: Page, expected: readonly Complex[]) {
  const entries = await page.locator('.gi-matrix tbody td').evaluateAll(cells =>
    cells.map(cell => (cell.querySelector('.gi-hidden') ?? cell).textContent ?? ''));
  expect(entries).toHaveLength(4);
  entries.forEach((text, index) => {
    const { value, tolerance } = readEntry(text);
    expect(Math.abs(value[0] - expected[index][0]), `real part of "${text}"`).toBeLessThanOrEqual(tolerance);
    expect(Math.abs(value[1] - expected[index][1]), `imaginary part of "${text}"`).toBeLessThanOrEqual(tolerance);
  });
}

test('the matrix shown for every gate is the one the simulator applies', async ({ page }) => {
  const ANGLES = [PI / 2, -3 * PI / 4, 0.7, -PI, 5];
  const cases = [
    ...FIXED.map(([name, matrix]) => ({ name, matrix, angle: null })),
    ...ANGLES.flatMap(angle => rotations(angle).map(([name, matrix]) => ({ name, matrix, angle }))),
  ];
  const text = cases.map(({ name, angle }) => (angle === null ? `${name}0` : `${name}0~${angle}`));
  await open(page, `2.${[...text, 'CX0-1', 'CZ1-0'].join('_')}`);
  for (const [index, { name, matrix, angle }] of cases.entries()) {
    const applied = matrixOf({ name, target: 0, control: null, angle });
    matrix.flat().forEach((value, part) => expect(Math.abs(applied[part] - value)).toBeLessThanOrEqual(1e-12));
    await choose(page, index);
    await expectMatrix(page, matrix);
  }
  await choose(page, cases.length);
  await expectMatrix(page, X);
  await expect(inspector(page).locator('dd')).toHaveText(['q1 unchanged', 'X acts on q1']);
  await choose(page, cases.length + 1);
  await expectMatrix(page, Z);
  await expect(inspector(page).locator('dd')).toHaveText(['q0 unchanged', 'Z acts on q0']);
});

test('removing a qubit drops only the gates on it, says how many, and undo restores them', async ({ page }) => {
  const circuit = '4.H0_CX0-3_RX3~0.123456789_X1_CZ3-2_CX2-1';
  await open(page, circuit);
  await button(page, 'Remove a qubit').click();
  await expect(notice(page)).toHaveText('Removed 3 gates that used q3. Undo restores them.');
  await expect(gates(page)).toHaveCount(3);
  expect(await sharedCircuit(page)).toBe('3.H0_X1_CX2-1');
  await expectState(page, Array.from({ length: 8 }, (_, k) => [k === 2 || k === 3 ? SQRT1_2 : 0, 0]));
  await button(page, 'Remove a qubit').click();
  await expect(notice(page)).toHaveText('Removed 1 gate that used q2. Undo restores it.');
  await button(page, 'Undo').click();
  await expect(notice(page)).toHaveText('');
  await button(page, 'Undo').click();
  await expect(gates(page)).toHaveCount(6);
  expect(await sharedCircuit(page)).toBe(circuit);
  await expectBlocked(button(page, 'Undo'), true);
});

test('qubits stop at one and six, and an unused qubit goes without a message', async ({ page }) => {
  await open(page, '1.X0', 0);
  const add = button(page, 'Add a qubit');
  const remove = button(page, 'Remove a qubit');
  await expectBlocked(remove, true);
  for (let n = 2; n <= 6; n += 1) {
    await expectBlocked(add, false);
    await add.click();
    // added qubits start in |0⟩ above q0, so |1⟩ keeps its index.
    await expectState(page, Array.from({ length: 2 ** n }, (_, k) => [k === 1 ? 1 : 0, 0]));
  }
  await expectBlocked(add, true);
  await add.click({ force: true });
  await expect(page.locator('.wt-stepper output')).toHaveText('6');
  await remove.click();
  await expect(page.locator('.wt-stepper output')).toHaveText('5');
  await expect(notice(page)).toHaveText('');
  await expect(heading(page)).toHaveText('X on q0');
});

test('clear empties the circuit in one step that undo reverses', async ({ page }) => {
  await open(page, '2.H0_CX0-1', 1);
  await button(page, 'Clear').click();
  await expect(gates(page)).toHaveCount(0);
  await expect(notice(page)).toHaveText('Cleared 2 gates. Undo restores them.');
  await expect(heading(page)).toHaveText('Gate details');
  await expectBlocked(button(page, 'Clear'), true);
  await expectState(page, [ONE, ZERO, ZERO, ZERO]);
  await button(page, 'Undo').click();
  expect(await sharedCircuit(page)).toBe('2.H0_CX0-1');
  await expectState(page, [real(SQRT1_2), ZERO, ZERO, real(SQRT1_2)]);
  await expectBlocked(button(page, 'Undo'), true);
});

const equalOn = (count: number, indices: readonly number[]): readonly Complex[] =>
  Array.from({ length: count }, (_, k) => [indices.includes(k) ? 1 / Math.sqrt(indices.length) : 0, 0]);
const PRESET_STATES: readonly [string, readonly Complex[]][] = [
  ['Bell pair', equalOn(4, [0, 3])],
  ['GHZ state', equalOn(8, [0, 7])],
  ['Phase interference', [[Math.sqrt(3) / 2, 0], [0, -0.5]]],
  ['W state', equalOn(8, [1, 2, 4])],
  // phase advances by π/4; rz gates leave the constant e^{-i5π/16}.
  ['Fourier transform', Array.from({ length: 8 }, (_, k) => {
    const [re, im] = polar(k * PI / 4 - 5 * PI / 16);
    return [re / Math.sqrt(8), im / Math.sqrt(8)] as const;
  })],
];

for (const [name, state] of PRESET_STATES) {
  test(`preset ${name} starts in the zero state and ends in its documented state`, async ({ page }) => {
    await open(page, '2.X1', 0);
    await button(page, 'Presets').click();
    const menu = page.getByRole('list', { name: 'Preset circuits' });
    await expect(menu.getByRole('button')).toHaveCount(PRESET_STATES.length);
    await menu.getByRole('button', { name }).click();
    await expect(menu).toHaveCount(0);
    await expect(notice(page)).toHaveText(`Loaded ${name}. Undo restores the previous circuit.`);
    await expect(heading(page)).toHaveText('Gate details');
    await expectState(page, state.map((_, k) => (k === 0 ? ONE : ZERO)));
    await button(page, 'To end').click();
    await expectState(page, state);
    await button(page, 'Undo').click();
    expect(await sharedCircuit(page)).toBe('2.X1');
    await expectBlocked(button(page, 'Undo'), true);
  });
}

test('a new edit clears redo, but an edit that changes nothing does not', async ({ page }) => {
  await open(page, '1.RX0~0.5', 0);
  await button(page, 'π').click();
  await button(page, 'π/2').click();
  await button(page, 'Undo').click();
  await expectBlocked(button(page, 'Redo'), false);
  await button(page, 'π').click();
  await expectBlocked(button(page, 'Redo'), false);
  await button(page, 'π/4').click();
  await expectBlocked(button(page, 'Redo'), true);
  await button(page, 'Redo').click({ force: true });
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(angleField(page)).toHaveValue('π/4');
  await button(page, 'Undo').click();
  await expect(angleField(page)).toHaveValue('π');
});

test('undo reaches back exactly 100 edits and redo returns through all of them', async ({ page }) => {
  await open(page, '1.RX0~0.5', 0);
  const press = (label: string, limit: number) => page.evaluate(async ([text, max]) => {
    const control = [...document.querySelectorAll<HTMLElement>('.wt button')].find(item => item.textContent === text)!;
    let count = 0;
    while (control.getAttribute('aria-disabled') === 'false' && count < Number(max)) {
      control.click();
      count += 1;
      await new Promise(resolve => setTimeout(resolve));
    }
    return count;
  }, [label, String(limit)]);
  // 105 edits cycle through the six common angles.
  await page.evaluate(async () => {
    const angles = [...document.querySelectorAll<HTMLElement>('.gi-common button')];
    for (let edit = 0; edit < 105; edit += 1) {
      angles[edit % 6].click();
      await new Promise(resolve => setTimeout(resolve));
    }
  });
  await expect(angleField(page)).toHaveValue('0');
  expect(await press('Undo', 200)).toBe(100);
  // the fifth edit is the oldest state kept.
  await expect(angleField(page)).toHaveValue('π/2');
  expect(await press('Redo', 200)).toBe(100);
  await expect(angleField(page)).toHaveValue('0');
});

test('selection follows its gate through edits and never points at a removed one', async ({ page }) => {
  await open(page, '2.X0_RX1~0.5_H0', 1);
  // removing an earlier gate shifts the selected one down.
  await page.locator('[data-gate-index="0"]').focus();
  await page.keyboard.press('Delete');
  await expect(inspector(page)).toContainText('Gate 1 of 2');
  await expect(heading(page)).toHaveText('RX(0.5000) on q1');
  await button(page, 'π').click();
  expect(await sharedCircuit(page)).toBe(`2.RX1~${PI}_H0`);
  await button(page, 'Undo').click();
  await expect(heading(page)).toHaveText('RX(0.5000) on q1');

  await button(page, 'Remove').click();
  await expect(gates(page)).toHaveCount(1);
  await expect(heading(page)).toHaveText('Gate details');
  await expect(page.locator('[data-gate-index][aria-pressed="true"]')).toHaveCount(0);
  await button(page, 'Undo').click();
  await button(page, 'Undo').click();
  expect(await sharedCircuit(page)).toBe('2.X0_RX1~0.5_H0');
  // at most one gate is selected and the inspector describes that gate.
  await choose(page, 2);
  await expect(heading(page)).toHaveText('H on q0');
  await button(page, 'Done').click();
  await expect(heading(page)).toHaveText('Gate details');
});

const live = (page: Page) => page.locator('.wt-live');

test('a toolbar message never comes back once another edit has been made', async ({ page }) => {
  await open(page, '2.X0_H1');
  await button(page, 'Clear').click();
  await expect(notice(page)).toHaveText('Cleared 2 gates. Undo restores them.');
  await page.locator('[data-gate="Y"]').click();
  await page.locator('.cb-slot[data-column="0"][data-qubit="0"]').click();
  await expect(gates(page)).toHaveCount(1);
  await expect(notice(page)).toHaveText('');
  await button(page, 'Remove').click();
  await expect(gates(page)).toHaveCount(0);
  // the circuit is empty again, but undo would now bring back only the y gate.
  await expect(notice(page)).toHaveText('');

  await button(page, 'Presets').click();
  await page.getByRole('list', { name: 'Preset circuits' }).getByRole('button', { name: 'GHZ state' }).click();
  await expect(notice(page)).toHaveText('Loaded GHZ state.');
  await choose(page, 0);
  await page.getByLabel('Target', { exact: true }).selectOption('1');
  await expect(notice(page)).toHaveText('');
  await page.getByLabel('Target', { exact: true }).selectOption('0');
  expect(await sharedCircuit(page)).toBe('3.H0_CX0-1_CX1-2');
  await expect(notice(page)).toHaveText('');

  await button(page, 'Remove a qubit').click();
  await expect(notice(page)).toHaveText('Removed 1 gate that used q2. Undo restores it.');
  await button(page, 'Add a qubit').click();
  await button(page, 'Remove a qubit').click();
  await expect(notice(page)).toHaveText('');
});

test('undo and redo say what changed', async ({ page }) => {
  await open(page, '2.X0_H1', 0);
  await expect(live(page)).toHaveText('');
  await page.getByLabel('Target', { exact: true }).selectOption('1');
  await button(page, 'Remove').click();
  await expect(live(page)).toHaveText('');
  await button(page, 'Undo').focus();
  await page.keyboard.press('Enter');
  await expect(live(page)).toHaveText('Undid: X on q1 removed from step 1.');
  await page.keyboard.press('Enter');
  await expect(live(page)).toHaveText('Undid: step 1 changed from X on q0 to X on q1.');
  await button(page, 'Redo').click();
  await expect(live(page)).toHaveText('Redid: step 1 changed from X on q0 to X on q1.');
  await button(page, 'Clear').click();
  await expect(live(page)).toHaveText('');
  await button(page, 'Undo').click();
  await expect(live(page)).toHaveText('Undid: 2 gates cleared.');
  await expect(notice(page)).toHaveText('');
});

test('undo and redo from the keyboard are spoken once, and the builder drops its older message', async ({ page }) => {
  await open(page, '2.H0_CX0-1');
  const builder = page.locator('.cb-announce');
  await gates(page).first().focus();
  await page.keyboard.press('Delete');
  await expect(builder).toHaveText('H on q0 removed.');
  await expect(live(page)).toHaveText('');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(live(page)).toHaveText('Undid: H on q0 removed from step 1.');
  await expect(builder).toHaveText('');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(live(page)).toHaveText('Redid: H on q0 removed from step 1.');
  await expect(builder).toHaveText('');
  // nothing is left to redo, so nothing is said again.
  await live(page).evaluate(region => {
    new MutationObserver(() => region.setAttribute('data-changed', '')).observe(region, { childList: true, subtree: true, characterData: true });
  });
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await gates(page).first().click();
  await expect(gates(page).first()).toHaveAttribute('aria-pressed', 'true');
  await expect(live(page)).not.toHaveAttribute('data-changed');

  await gates(page).first().press('Delete');
  await expect(builder).toHaveText('CX q0 → q1 removed.');
  await expect(live(page)).toHaveText('');
  await button(page, 'Undo').click();
  await expect(live(page)).toHaveText('Undid: CX q0 → q1 removed from step 1.');
  await expect(builder).toHaveText('');
});

test('undo speaks again when two changes read the same', async ({ page }) => {
  await open(page, '1.RX0~0.50001', 0);
  for (const text of ['0.50002', '0.50003']) {
    await angleField(page).fill(text);
    await angleField(page).press('Enter');
  }
  const words = 'Undid: step 1 changed from RX(0.5000) on q0 to RX(0.5000) on q0.';
  await button(page, 'Undo').click();
  await expect(live(page)).toHaveText(words);
  await live(page).evaluate(region => {
    new MutationObserver(() => region.setAttribute('data-changed', '')).observe(region, { childList: true, subtree: true, characterData: true });
  });
  await button(page, 'Undo').click();
  await expect(live(page)).toHaveAttribute('data-changed', '');
  await expect(live(page)).toHaveText(words);
});

test('very large angles stay finite and fit in the inspector', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, '1.RX0~1e308_RZ0~-123456789012345680000_RY0~1.5', 0);
    const fits = async () => {
      await expect(inspector(page)).not.toContainText('Infinity');
      const overflow = await inspector(page).evaluate(panel => [panel, ...panel.querySelectorAll('h3, p, input[type="text"]')]
        .filter(item => item.scrollWidth > item.clientWidth).map(item => `${item.tagName} ${item.className}`));
      expect(overflow).toEqual([]);
    };
    await expect(heading(page)).toHaveText('RX(1e308) on q0');
    await expect(inspector(page)).toContainText('1e308 rad');
    // the same angle in degrees is larger than any double.
    await expect(inspector(page)).not.toContainText('°');
    await fits();
    await choose(page, 1);
    await expect(heading(page)).toHaveText('RZ(−1.2346e20) on q0');
    await expect(inspector(page)).toContainText('−1.2346e20 rad −7.0736e21°');
    await fits();
    await choose(page, 2);
    await angleField(page).fill('9999999.9999');
    await angleField(page).press('Enter');
    await expect(angleField(page)).toHaveValue('9999999.9999');
    await fits();
    await angleField(page).fill('1e20');
    await angleField(page).press('Enter');
    await expect(angleField(page)).toHaveValue('1e20');
    await fits();
  }
});

for (const colorScheme of ['dark', 'light'] as const) {
  test(`the angle slider and pressed angle are visible in ${colorScheme} forced colors`, async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active', colorScheme });
    await open(page, '1.RX0~0.8', 0);
    await page.mouse.move(0, 0);
    // distinct colors along the middle of the slider: background, track, and thumb or filled track.
    const png = (await slider(page).screenshot()).toString('base64');
    const seen = await page.evaluate(async data => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const at = (x: number, y: number) => context.getImageData(Math.round(x), Math.round(y), 1, 1).data.join();
      const middle = image.height / 2;
      const thumb = 8 + (image.width - 16) * (12 / 48 + 2) / 4;
      return { page: at(20, 4), track: at(20, middle), thumb: at(thumb, middle), thumbEdge: at(thumb, middle - 6) };
    }, png);
    expect(seen.track).not.toBe(seen.page);
    expect(seen.thumb).not.toBe(seen.page);
    expect(seen.thumb).not.toBe(seen.track);
    expect(seen.thumbEdge).toBe(seen.thumb);

    await button(page, 'π/4').click();
    const border = (name: string) => button(page, name).evaluate(item => getComputedStyle(item).borderColor);
    expect(await border('π/4')).not.toBe(await border('π/2'));
  });
}
