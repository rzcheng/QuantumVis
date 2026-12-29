import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';

// edits jump straight to their result; one test below turns the animation back on.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const CELL = 52;
const FIELD_PAD = 14;
// a gate leaving the palette floats this far above a finger.
const FINGER_LIFT = 38;
const R = Math.SQRT1_2;

type Amplitude = number | readonly [real: number, imag: number];
interface Point { readonly x: number; readonly y: number }

const chip = (page: Page, name: string) => page.locator(`[data-gate="${name}"]`);
const gate = (page: Page, index: number) => page.locator(`[data-gate-index="${index}"]`);
const ghost = (page: Page) => page.locator('.cb-ghost');
const announcement = (page: Page) => page.locator('.cb-announce');
const slider = (page: Page) => page.getByRole('slider', { name: 'Step', exact: true });
const amplitudes = (page: Page) => page.getByRole('region', { name: 'State vector values' }).locator('tbody td:nth-of-type(1)');

async function open(page: Page, circuit: string, step?: number) {
  await page.goto(`playground/?c=${circuit}${step === undefined ? '' : `&step=${step}`}`);
  await page.getByRole('button', { name: 'Show table of values' }).click();
}

function complexText(value: Amplitude): string {
  const [real, imag] = typeof value === 'number' ? [value, 0] : value;
  const sign = (part: number) => part < 0 && Number(part.toFixed(6)) !== 0;
  return `${sign(real) ? '−' : ''}${Math.abs(real).toFixed(6)} ${sign(imag) ? '−' : '+'} ${Math.abs(imag).toFixed(6)}i`;
}

// every amplitude, listed or not: anything left out must be zero. keys read q[n-1]…q0.
async function expectState(page: Page, expected: Readonly<Record<string, Amplitude>>) {
  const qubits = Object.keys(expected)[0].length;
  const rows = Array.from({ length: 2 ** qubits }, (_, index) =>
    complexText(expected[index.toString(2).padStart(qubits, '0')] ?? 0));
  await expect(amplitudes(page)).toHaveText(rows);
}

async function expectFinalState(page: Page, expected: Readonly<Record<string, Amplitude>>) {
  await slider(page).press('End');
  await expectState(page, expected);
}

async function expectGates(page: Page, labels: readonly string[]) {
  await expect.poll(() => page.locator('[data-gate-index]').evaluateAll(gates => gates.map(item => item.getAttribute('aria-label'))))
    .toEqual(labels.map((label, index) => `Step ${index + 1}: ${label}`));
}

// the middle of a cell in client coordinates, wherever the board is scrolled.
async function cell(page: Page, column: number, qubit: number): Promise<Point> {
  const field = (await page.locator('.cb-field').boundingBox())!;
  return { x: field.x + FIELD_PAD + (column + 0.5) * CELL, y: field.y + (qubit + 0.5) * CELL };
}

async function lift(page: Page, source: Locator, row = 0) {
  // hover waits for the gate to stop sliding.
  await source.hover({ position: { x: 22, y: row * CELL + 22 } });
  await page.mouse.down();
}

async function dragTo(page: Page, source: Locator, column: number, qubit: number, row = 0) {
  await lift(page, source, row);
  const end = await cell(page, column, qubit);
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await expect(ghost(page)).toBeVisible();
  await page.mouse.up();
  await expect(ghost(page)).toHaveCount(0);
}

async function below(page: Page): Promise<Point> {
  const board = (await page.locator('.cb-scroll').boundingBox())!;
  return { x: board.x + 200, y: board.y + board.height + 60 };
}

test.describe('mouse drags', () => {
  test('palette gates land on the wire and column they are dropped on', async ({ page }) => {
    await open(page, '1.2.');
    await expectState(page, { '00': 1 });
    await dragTo(page, chip(page, 'H'), 0, 1);
    await expectState(page, { '00': R, '10': R });
    // past the last gate still means the next free column.
    await dragTo(page, chip(page, 'S'), 5, 1);
    await expectGates(page, ['H on q1', 'S on q1']);
    await expectState(page, { '00': R, '10': [0, R] });
    // between the two: S now follows Z.
    await dragTo(page, chip(page, 'Z'), 1, 1);
    await expectGates(page, ['H on q1', 'Z on q1', 'S on q1']);
    await expectState(page, { '00': R, '10': -R });
    await expectFinalState(page, { '00': R, '10': [0, -R] });
    await dragTo(page, chip(page, 'X'), 0, 0);
    await expectState(page, { '01': 1 });
    await expectFinalState(page, { '01': R, '11': [0, -R] });
  });

  test('a rotation is dropped with an angle of π/2', async ({ page }) => {
    await open(page, '1.2.');
    await dragTo(page, chip(page, 'RX'), 0, 0);
    await expectState(page, { '00': R, '01': [0, -R] });
  });

  test('reordering gates in both directions changes the state', async ({ page }) => {
    await open(page, '1.1.X0_H0_S0');
    await expectState(page, { 0: R, 1: [0, -R] });
    await dragTo(page, gate(page, 0), 2, 0);
    await expectGates(page, ['H on q0', 'S on q0', 'X on q0']);
    await expectState(page, { 0: [0, R], 1: R });
    await dragTo(page, gate(page, 1), 0, 0);
    await expectGates(page, ['S on q0', 'H on q0', 'X on q0']);
    await expectState(page, { 0: 1 });
    await expectFinalState(page, { 0: R, 1: R });
  });

  test('a gate moves to another wire, alone or together with a reorder', async ({ page }) => {
    await open(page, '1.3.X0_CX0-1');
    await expectState(page, { '011': 1 });
    await dragTo(page, gate(page, 0), 0, 2);
    await expectGates(page, ['X on q2', 'CX q0 → q1']);
    await expectFinalState(page, { '100': 1 });
    await dragTo(page, gate(page, 0), 1, 0);
    await expectGates(page, ['CX q0 → q1', 'X on q0']);
    await expectFinalState(page, { '001': 1 });
  });

  test('dropping a placed gate off the board removes only that gate', async ({ page }) => {
    await open(page, '1.2.X0_X1_H0');
    await expectState(page, { 10: R, 11: -R });
    await lift(page, gate(page, 0));
    const outside = await below(page);
    await page.mouse.move(outside.x, outside.y, { steps: 6 });
    await expect(page.getByText('Release to remove')).toBeVisible();
    await page.mouse.up();
    await expectGates(page, ['X on q1', 'H on q0']);
    await expectFinalState(page, { 10: R, 11: R });
    await page.keyboard.press('ControlOrMeta+z');
    await expectFinalState(page, { 10: R, 11: -R });
  });

  test('a palette gate dropped off the board changes nothing', async ({ page }) => {
    await open(page, '1.1.H0');
    await lift(page, chip(page, 'X'));
    const outside = await below(page);
    await page.mouse.move(outside.x, outside.y, { steps: 6 });
    await expect(ghost(page)).toBeVisible();
    await page.mouse.up();
    await expect(announcement(page)).toHaveText('X was dropped outside the circuit, so nothing changed.');
    await expectGates(page, ['H on q0']);
    await expectState(page, { 0: R, 1: R });
  });

  test('Escape cancels a drag, and the later release does nothing', async ({ page }) => {
    await open(page, '1.2.X0_H0');
    for (const source of [gate(page, 0), chip(page, 'X')]) {
      await lift(page, source);
      const end = await cell(page, 1, 1);
      await page.mouse.move(end.x, end.y, { steps: 6 });
      await expect(page.locator('.cb-placeholder')).toHaveAttribute('data-qubit', '1');
      await page.keyboard.press('Escape');
      await expect(ghost(page)).toHaveCount(0);
      await expect(announcement(page)).toHaveText('Drag canceled. The circuit is unchanged.');
      await page.mouse.up();
      await expectGates(page, ['X on q0', 'H on q0']);
      await expectState(page, { '00': R, '01': -R });
    }
    // the next drag starts cleanly.
    await dragTo(page, gate(page, 0), 1, 0);
    await expectState(page, { '00': R, '01': R });
  });

  test('an animated edit settles on the exact gate', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, '1.2.H0');
    await dragTo(page, chip(page, 'CX'), 1, 1);
    await expectState(page, { '00': R, 11: R });
    await expect(slider(page)).toHaveValue('2');
  });
});

test.describe('two-qubit gates', () => {
  test('CX targets the wire it is dropped on and takes its neighbor as control', async ({ page }) => {
    await open(page, '1.2.X0');
    await dragTo(page, chip(page, 'CX'), 1, 1);
    await expectGates(page, ['X on q0', 'CX q0 → q1']);
    await expectState(page, { 11: 1 });
    // control q1 is set by now, so this one clears q0.
    await dragTo(page, chip(page, 'CX'), 2, 0);
    await expectGates(page, ['X on q0', 'CX q0 → q1', 'CX q1 → q0']);
    await expectState(page, { 10: 1 });
  });

  test('CZ flips the sign only where both of its qubits are 1', async ({ page }) => {
    await open(page, '1.3.H0_H1_X2');
    await dragTo(page, chip(page, 'CZ'), 3, 1);
    await expectState(page, { 100: 0.5, 101: 0.5, 110: 0.5, 111: -0.5 });
    // control moves from q0 to q2, which is always 1.
    await dragTo(page, gate(page, 3), 3, 2);
    await expectGates(page, ['H on q0', 'H on q1', 'X on q2', 'CZ q2, q1']);
    await expectState(page, { 100: 0.5, 101: 0.5, 110: -0.5, 111: -0.5 });
  });

  test('either end can be dragged on its own', async ({ page }) => {
    await open(page, '1.3.X0_CX0-1');
    await dragTo(page, gate(page, 1), 1, 2, 1);
    await expectGates(page, ['X on q0', 'CX q0 → q2']);
    await expectState(page, { 101: 1 });
    // the control dot sits on the first row of this gate.
    await dragTo(page, gate(page, 1), 1, 1);
    await expectGates(page, ['X on q0', 'CX q1 → q2']);
    await expectState(page, { '001': 1 });
  });

  test('dropping one end on the other swaps control and target', async ({ page }) => {
    await open(page, '1.2.X0_CX0-1');
    await expectState(page, { 11: 1 });
    await dragTo(page, gate(page, 1), 1, 0, 1);
    await expectGates(page, ['X on q0', 'CX q1 → q0']);
    await expectState(page, { '01': 1 });
    // now the control is on the lower wire; drop it on the target.
    await dragTo(page, gate(page, 1), 1, 0, 1);
    await expectGates(page, ['X on q0', 'CX q0 → q1']);
    await expectState(page, { 11: 1 });
  });

  test('CX and CZ are unavailable on one qubit and return with a second', async ({ page }) => {
    await open(page, '1.1.X0');
    for (const name of ['CX', 'CZ']) {
      await expect(chip(page, name)).toHaveAttribute('aria-disabled', 'true');
      await lift(page, chip(page, name));
      const end = await cell(page, 1, 0);
      await page.mouse.move(end.x, end.y, { steps: 6 });
      await page.mouse.up();
      await chip(page, name).focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.cb-slot')).toHaveCount(0);
      await expectGates(page, ['X on q0']);
      await expectState(page, { 1: 1 });
    }
    await page.getByRole('button', { name: 'Add a qubit' }).click();
    await expect(chip(page, 'CX')).toHaveAttribute('aria-disabled', 'false');
    await dragTo(page, chip(page, 'CX'), 1, 1);
    await expectState(page, { 11: 1 });
  });
});

test.describe('placement without dragging', () => {
  test('a clicked gate goes where the next click lands, even over a placed gate', async ({ page }) => {
    await open(page, '1.2.X0_H0');
    await chip(page, 'H').click();
    await expect(chip(page, 'H')).toHaveAttribute('aria-pressed', 'true');
    const occupied = await cell(page, 0, 0);
    await page.mouse.click(occupied.x, occupied.y);
    await expectGates(page, ['H on q0', 'X on q0', 'H on q0']);
    await expectState(page, { '00': R, '01': R });
    await expectFinalState(page, { '00': 1 });
    // placement is one shot: this click only selects.
    await expect(chip(page, 'H')).toHaveAttribute('aria-pressed', 'false');
    await gate(page, 1).click();
    await expect(gate(page, 1)).toHaveAttribute('aria-pressed', 'true');
    await expectState(page, { '00': 1 });
  });

  test('Escape, Cancel and a second click all put the gate back', async ({ page }) => {
    await open(page, '1.2.X1');
    const slots = page.locator('.cb-slot');
    const ways = [
      () => page.keyboard.press('Escape'),
      () => page.getByRole('button', { name: 'Cancel', exact: true }).click(),
      () => chip(page, 'X').click(),
    ];
    for (const putBack of ways) {
      await chip(page, 'X').click();
      await expect(slots).toHaveCount(4);
      await putBack();
      await expect(slots).toHaveCount(0);
      const wire = await cell(page, 1, 0);
      await page.mouse.click(wire.x, wire.y);
      await expectGates(page, ['X on q1']);
      await expectState(page, { 10: 1 });
    }
  });

  test('a Bell circuit can be built, reordered and cleared with the keyboard alone', async ({ page }) => {
    const tabTo = async (target: Locator, key = 'Tab') => {
      for (let presses = 0; presses < 60; presses++) {
        if (await target.evaluate(node => node === document.activeElement)) return;
        await page.keyboard.press(key);
      }
      await expect(target).toBeFocused();
    };
    await page.goto('playground/?c=1.2.');
    await tabTo(page.getByRole('button', { name: 'Show table of values' }));
    await page.keyboard.press('Enter');
    await expectState(page, { '00': 1 });

    await tabTo(chip(page, 'H'), 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Place H on q0 as step 1' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(gate(page, 0)).toBeFocused();
    await expectState(page, { '00': R, '01': R });

    await tabTo(chip(page, 'CX'), 'Shift+Tab');
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Place CX on q0 as step 2' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Place CX on q1 as step 2' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(gate(page, 1)).toBeFocused();
    await expectState(page, { '00': R, 11: R });

    // with CX first its control is still 0, so nothing is entangled.
    await page.keyboard.press('Shift+ArrowLeft');
    await expect(gate(page, 0)).toBeFocused();
    await expectGates(page, ['CX q0 → q1', 'H on q0']);
    await expectState(page, { '00': 1 });
    await page.keyboard.press('ArrowRight');
    await expect(gate(page, 1)).toBeFocused();
    await page.keyboard.press('Shift+ArrowDown');
    await expectGates(page, ['CX q0 → q1', 'H on q1']);
    await expectState(page, { '00': R, 10: R });

    await page.keyboard.press('Delete');
    await expect(gate(page, 0)).toBeFocused();
    await expectState(page, { '00': 1 });
    await page.keyboard.press('Backspace');
    await expect(chip(page, 'X')).toBeFocused();
    await expectGates(page, []);
    await expectState(page, { '00': 1 });
  });

  test('Delete removes the selected gate and keeps the cursor on the same gates', async ({ page }) => {
    await open(page, '1.2.X0_X1_H1', 2);
    await expectState(page, { 11: 1 });
    await gate(page, 0).click();
    await page.keyboard.press('Delete');
    await expectGates(page, ['X on q1', 'H on q1']);
    await expect(slider(page)).toHaveValue('1');
    await expectState(page, { 10: 1 });
    await expectFinalState(page, { '00': R, 10: -R });
    // it stays selected while focus is elsewhere in the builder.
    await gate(page, 0).click();
    await page.getByRole('button', { name: 'Go to step 2: after H on q1' }).focus();
    await page.keyboard.press('Backspace');
    await expectGates(page, ['H on q1']);
    await expectState(page, { '00': R, 10: R });
  });
});

test.describe('long circuits', () => {
  const ANGLE = 0.1;
  const turns = (count: number) => `1.2.${Array(count).fill(`RY0~${ANGLE}`).join('_')}`;
  // Z reverses the rotation built up before it, so the state tells exactly which column it is in.
  const withZ = (count: number, column: number) => {
    const half = ((count - 2 * column) * ANGLE) / 2;
    return { '00': Math.cos(half), '01': Math.sin(half) };
  };

  test('a drop on a scrolled board lands in the column under the pointer', async ({ page }) => {
    await open(page, turns(40), 0);
    const board = page.locator('.cb-scroll');
    await board.evaluate(node => { node.scrollLeft = 520; });
    await expect.poll(() => board.evaluate(node => node.scrollLeft)).toBe(520);
    await dragTo(page, chip(page, 'Z'), 14, 0);
    await expect(gate(page, 14)).toHaveAccessibleName('Step 15: Z on q0');
    await expectFinalState(page, withZ(40, 14));
  });

  test('holding a gate at an edge scrolls the board to the far columns and back', async ({ page }) => {
    await open(page, turns(40).replace('1.2.', '1.2.Z0_'), 0);
    const board = page.locator('.cb-scroll');
    const scrolled = () => board.evaluate(node => node.scrollLeft);
    const end = await board.evaluate(node => node.scrollWidth - node.clientWidth);
    expect(end).toBeGreaterThan(CELL * 10);
    const pushTo = async (inset: (width: number) => number) => {
      const box = (await board.boundingBox())!;
      await page.mouse.move(box.x + inset(box.width), box.y + CELL / 2, { steps: 6 });
    };

    await lift(page, gate(page, 0));
    await pushTo(width => width - 4);
    await expect.poll(scrolled).toBeGreaterThanOrEqual(end - 1);
    await page.mouse.up();
    await expect(gate(page, 40)).toHaveAccessibleName('Step 41: Z on q0');
    await expectFinalState(page, withZ(40, 40));

    await lift(page, gate(page, 40));
    await pushTo(() => 48);
    await expect.poll(scrolled).toBe(0);
    await page.mouse.up();
    await expect(gate(page, 0)).toHaveAccessibleName('Step 1: Z on q0');
    await expectFinalState(page, withZ(40, 0));
  });

  test('at 128 gates nothing can be added, but gates still move and leave', async ({ page }) => {
    await open(page, `1.2.H1_${Array(127).fill('X0').join('_')}`);
    await expectState(page, { '01': R, 11: R });
    for (const name of ['X', 'RX', 'CX']) await expect(chip(page, name)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.cb-hint')).toHaveText('This circuit is full at 128 gates. Remove one to add another.');
    await lift(page, chip(page, 'X'));
    const wire = await cell(page, 127, 1);
    await page.mouse.move(wire.x, wire.y, { steps: 6 });
    await page.mouse.up();
    await chip(page, 'X').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.cb-slot')).toHaveCount(0);
    await expect(page.locator('[data-gate-index]')).toHaveCount(128);
    await expectState(page, { '01': R, 11: R });

    // moving is not adding.
    await dragTo(page, gate(page, 127), 127, 1);
    await expect(page.locator('[data-gate-index]')).toHaveCount(128);
    await expectFinalState(page, { '00': R, 10: R });
    await gate(page, 127).press('Delete');
    await expect(page.locator('[data-gate-index]')).toHaveCount(127);
    await expect(chip(page, 'Z')).toHaveAttribute('aria-disabled', 'false');
    await dragTo(page, chip(page, 'Z'), 127, 1);
    await expect(page.locator('[data-gate-index]')).toHaveCount(128);
    await expectState(page, { '00': R, 10: -R });
    await expect(chip(page, 'Z')).toHaveAttribute('aria-disabled', 'true');
  });
});

test.describe('touch at 390px', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  const touch = (session: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', point?: Point) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ x: point.x, y: point.y }] : [] });
  const slide = async (session: CDPSession, from: Point, to: Point) => {
    for (let step = 1; step <= 6; step++) {
      await touch(session, 'touchMove', { x: from.x + (to.x - from.x) * step / 6, y: from.y + (to.y - from.y) * step / 6 });
    }
  };
  // puts the palette and the board on screen together, then waits for the target to rest.
  const settle = async (page: Page, target: Locator): Promise<Point> => {
    await page.locator('.cb').evaluate(node => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await target.hover({ trial: true });
    const box = (await target.boundingBox())!;
    return { x: box.x + 22, y: box.y + 22 };
  };

  test('gates are dragged from the palette without scrolling the page', async ({ page }) => {
    await open(page, '1.2.');
    const session = await page.context().newCDPSession(page);
    const place = async (name: string, column: number, qubit: number) => {
      const start = await settle(page, chip(page, name));
      const scroll = await page.evaluate(() => window.scrollY);
      const over = await cell(page, column, qubit);
      const end = { x: over.x, y: over.y + FINGER_LIFT };
      await touch(session, 'touchStart', start);
      await slide(session, start, end);
      await expect(page.locator('.cb-placeholder')).toHaveAttribute('data-qubit', String(qubit));
      expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
      await touch(session, 'touchEnd');
      await expect(ghost(page)).toHaveCount(0);
    };
    await place('H', 0, 0);
    await expectState(page, { '00': R, '01': R });
    await place('CX', 1, 1);
    await expectGates(page, ['H on q0', 'CX q0 → q1']);
    await expectState(page, { '00': R, 11: R });
  });

  test('a held gate can be moved, canceled by the system, or removed', async ({ page }) => {
    await open(page, '1.2.X0_H0');
    const session = await page.context().newCDPSession(page);
    const hold = async (index: number): Promise<Point> => {
      const start = await settle(page, gate(page, index));
      await touch(session, 'touchStart', start);
      await expect(ghost(page)).toBeVisible();
      return start;
    };
    let start = await hold(0);
    await slide(session, start, await cell(page, 1, 1));
    await expect(page.locator('.cb-placeholder')).toHaveAttribute('data-qubit', '1');
    await touch(session, 'touchCancel');
    await expect(announcement(page)).toHaveText('Drag canceled. The circuit is unchanged.');
    await expect(ghost(page)).toHaveCount(0);
    await expectGates(page, ['X on q0', 'H on q0']);
    await expectState(page, { '00': R, '01': -R });

    start = await hold(0);
    await slide(session, start, await cell(page, 1, 1));
    await touch(session, 'touchEnd');
    await expectGates(page, ['H on q0', 'X on q1']);
    await expectState(page, { 10: R, 11: R });

    start = await hold(0);
    await slide(session, start, await below(page));
    await expect(page.getByText('Release to remove')).toBeVisible();
    await touch(session, 'touchEnd');
    await expectGates(page, ['X on q1']);
    await expectFinalState(page, { 10: 1 });
  });

  test('a quick swipe across a placed gate scrolls the board and edits nothing', async ({ page }) => {
    await open(page, `1.2.H0_${Array(20).fill('X1').join('_')}`, 0);
    const session = await page.context().newCDPSession(page);
    const start = await settle(page, gate(page, 4));
    // sent as one burst, well inside the hold delay.
    await Promise.all([
      touch(session, 'touchStart', start),
      ...[30, 60, 90, 120, 150].map(distance => touch(session, 'touchMove', { x: start.x - distance, y: start.y })),
    ]);
    await expect.poll(() => page.locator('.cb-scroll').evaluate(node => node.scrollLeft)).toBeGreaterThan(50);
    await expect(ghost(page)).toHaveCount(0);
    await touch(session, 'touchEnd');
    await expect(page.locator('[data-gate-index]')).toHaveCount(21);
    await expect(gate(page, 4)).toHaveAttribute('aria-pressed', 'false');
    await expectFinalState(page, { '00': R, '01': R });
  });

  test('tapping a gate and then a wire places it', async ({ page }) => {
    await open(page, '1.2.X0');
    await chip(page, 'CX').tap();
    await page.locator('.cb-slot[data-column="1"][data-qubit="1"]').tap();
    await expectGates(page, ['X on q0', 'CX q0 → q1']);
    await expectState(page, { 11: 1 });
  });
});

test.describe('edits that arrive during a gesture', () => {
  const crash = (page: Page) => page.getByText('The playground stopped working');

  test('undo during a drag onto a wire it removes drops the drag', async ({ page }) => {
    await open(page, '1.2.H0_CX0-1');
    await page.getByRole('button', { name: 'Add a qubit' }).click();
    await lift(page, chip(page, 'H'));
    const wire = await cell(page, 2, 2);
    await page.mouse.move(wire.x, wire.y, { steps: 6 });
    await expect(page.locator('.cb-placeholder')).toHaveAttribute('data-qubit', '2');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(crash(page)).toHaveCount(0);
    await expect(ghost(page)).toHaveCount(0);
    await expect(announcement(page)).toHaveText('Drag canceled.');
    await page.mouse.up();
    await expectGates(page, ['H on q0', 'CX q0 → q1']);
    await expectState(page, { '00': R, 11: R });
  });

  test('undo while dragging the gate it removes drops the drag', async ({ page }) => {
    await open(page, '1.2.H0');
    await dragTo(page, chip(page, 'X'), 1, 0);
    await lift(page, gate(page, 1));
    const wire = await cell(page, 0, 1);
    await page.mouse.move(wire.x, wire.y, { steps: 6 });
    await expect(ghost(page)).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(ghost(page)).toHaveCount(0);
    await page.mouse.up();
    await expectGates(page, ['H on q0']);
    await expectState(page, { '00': R, '01': R });
  });

  test('undo of the wire or column under a placement keeps placement usable', async ({ page }) => {
    await open(page, '1.2.H0_CX0-1');
    await page.getByRole('button', { name: 'Add a qubit' }).click();
    await chip(page, 'H').press('Enter');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Place H on q2 as step 3' })).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.getByRole('button', { name: 'Place H on q1 as step 3' })).toBeFocused();
    await page.keyboard.press('Escape');

    await dragTo(page, chip(page, 'X'), 2, 1);
    await chip(page, 'H').press('Enter');
    await expect(page.getByRole('button', { name: 'Place H on q1 as step 4' })).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.getByRole('button', { name: 'Place H on q1 as step 3' })).toBeFocused();
    await expect(page.locator('.cb-placeholder')).toHaveAttribute('data-column', '2');
    await expect(page.locator('.cb-slot[tabindex="0"]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Remove a qubit' }).click();
    await expect(page.locator('.cb-slot[tabindex="0"]')).toHaveCount(1);
  });

  test('undo of a focused gate leaves keyboard focus on the board', async ({ page }) => {
    await open(page, '1.2.X0');
    await dragTo(page, chip(page, 'H'), 1, 0);
    await expect(gate(page, 1)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(gate(page, 0)).toBeFocused();
  });

  test('removing the second qubit puts an armed CX away for good', async ({ page }) => {
    await open(page, '1.2.X0');
    await chip(page, 'CX').click();
    await page.getByRole('button', { name: 'Remove a qubit' }).click();
    await expect(announcement(page)).toHaveText('Placement canceled.');
    await gate(page, 0).click();
    await expect(gate(page, 0)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(gate(page, 0)).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Add a qubit' }).click();
    await expect(chip(page, 'CX')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.cb-slot')).toHaveCount(0);
  });

  test('a press that commits a typed angle still drags', async ({ page }) => {
    await open(page, '1.1.RX0~1');
    await gate(page, 0).click();
    await page.getByRole('textbox', { name: 'Angle θ' }).fill('pi/3');
    await dragTo(page, chip(page, 'H'), 1, 0);
    await expectGates(page, ['RX(π/3) on q0', 'H on q0']);
    // the same holds for the gate whose angle was typed.
    await gate(page, 0).click();
    await page.getByRole('textbox', { name: 'Angle θ' }).fill('pi/4');
    await dragTo(page, gate(page, 0), 1, 0);
    await expectGates(page, ['H on q0', 'RX(π/4) on q0']);
  });

  test('Escape also discards the click that follows when the button is released', async ({ page }) => {
    await open(page, '1.2.X0');
    for (const source of [chip(page, 'H'), gate(page, 0)]) {
      await source.hover({ position: { x: 10, y: 10 } });
      const box = (await source.boundingBox())!;
      await page.mouse.down();
      await page.mouse.move(box.x + 30, box.y + 30, { steps: 5 });
      await expect(ghost(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(announcement(page)).toHaveText('Drag canceled. The circuit is unchanged.');
      // long enough for any deferred cleanup to run before the release.
      await page.waitForTimeout(50);
      await page.mouse.up();
      await expect(source).toHaveAttribute('aria-pressed', 'false');
      // only that one click is lost.
      await source.click();
      await expect(source).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
    }
  });
});

test.describe('the preview matches the drop', () => {
  test('when the page scrolls under a pointer that is not moving', async ({ page }) => {
    await open(page, '1.6.H0');
    await page.evaluate(() => window.scrollTo(0, 0));
    await lift(page, chip(page, 'H'));
    const wire = await cell(page, 1, 4);
    await page.mouse.move(wire.x, wire.y, { steps: 6 });
    const placeholder = page.locator('.cb-placeholder');
    await expect(placeholder).toHaveAttribute('data-qubit', '4');
    await page.evaluate(distance => window.scrollBy({ top: distance, behavior: 'instant' }), CELL);
    await expect(placeholder).toHaveAttribute('data-qubit', '5');
    await page.mouse.up();
    await expect(announcement(page)).toHaveText('H on q5 added as step 2.');
  });

  test('when playback runs on, which must not scroll the board under the pointer', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, `1.2.${Array(60).fill('X0').join('_')}`, 12);
    const board = page.locator('.cb-scroll');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await lift(page, chip(page, 'H'));
    const wire = await cell(page, 4, 1);
    await page.mouse.move(wire.x, wire.y, { steps: 6 });
    await expect(page.locator('.cb-placeholder')).toHaveAttribute('data-column', '4');
    await expect.poll(async () => Number(await slider(page).inputValue()), { timeout: 10_000 }).toBeGreaterThanOrEqual(17);
    expect(await board.evaluate(node => node.scrollLeft)).toBe(0);
    await page.mouse.up();
    await expect(announcement(page)).toHaveText('H on q1 added as step 5.');
  });
});

test.describe('keyboard focus', () => {
  test('every way out of placement returns to the gate and says so', async ({ page }) => {
    await open(page, '1.2.X0');
    const ways = [
      () => page.keyboard.press('Escape'),
      () => page.getByRole('button', { name: 'Cancel', exact: true }).press('Enter'),
      () => chip(page, 'H').press('Enter'),
    ];
    for (const putBack of ways) {
      await chip(page, 'H').press('Enter');
      await expect(page.getByRole('button', { name: 'Place H on q0 as step 2' })).toBeFocused();
      await expect(announcement(page)).toContainText('H ready to place.');
      await putBack();
      await expect(chip(page, 'H')).toBeFocused();
      await expect(announcement(page)).toHaveText('Placement canceled.');
    }
  });

  test('arming a gate from the keyboard moves focus before the next frame', async ({ page }) => {
    await open(page, '1.2.X0');
    const label = await chip(page, 'H').evaluate(async node => {
      // a click without a pointer is what Enter sends.
      (node as HTMLElement).click();
      await Promise.resolve();
      return document.activeElement?.getAttribute('aria-label');
    });
    expect(label).toBe('Place H on q0 as step 2');
  });

  test('moving past an identical gate keeps going', async ({ page }) => {
    await open(page, '1.1.H0_H0_X0');
    await gate(page, 0).focus();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(gate(page, 1)).toBeFocused();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(gate(page, 2)).toBeFocused();
    await expectGates(page, ['H on q0', 'X on q0', 'H on q0']);
  });

  test('swapping identical gates does not pull focus back later', async ({ page }) => {
    await open(page, '1.1.H0_H0_RX0~1');
    await gate(page, 0).focus();
    await page.keyboard.press('Shift+ArrowRight');
    await gate(page, 2).click();
    const angle = page.getByRole('slider', { name: 'Angle slider' });
    await angle.press('ArrowRight');
    await expect(gate(page, 2)).not.toHaveAccessibleName('Step 3: RX(1.0000) on q0');
    await expect(angle).toBeFocused();
  });

  test('a moved or edited gate keeps its element, and a reorder slides both gates', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, '1.2.H0_X0_RY0~1');
    await page.locator('[data-gate-index]').evaluateAll(gates => gates.forEach((node, index) => node.setAttribute('data-mark', String(index))));
    const marks = () => page.locator('[data-gate-index]').evaluateAll(gates => gates.map(node => node.getAttribute('data-mark')));
    await gate(page, 0).focus();
    const sliding = await gate(page, 0).evaluate(async node => {
      node.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true }));
      await new Promise(requestAnimationFrame);
      return [...document.querySelectorAll('[data-gate-index]')].map(item => item.getAnimations().length > 0);
    });
    expect(await marks()).toEqual(['1', '0', '2']);
    expect(sliding).toEqual([true, true, false]);
    await expect(gate(page, 1)).toBeFocused();
    await gate(page, 2).click();
    await page.getByRole('slider', { name: 'Angle slider' }).press('ArrowRight');
    await expect(gate(page, 2)).not.toHaveAccessibleName('Step 3: RY(1.0000) on q0');
    expect(await marks()).toEqual(['1', '0', '2']);
  });

  test('the gate shortcuts are written out while a gate has keyboard focus', async ({ page }) => {
    await open(page, '1.2.X0');
    const hint = page.locator('.cb-hint');
    const keys = 'Shift+arrow keys move this gate. Enter selects it. Delete removes it.';
    await expect(hint).not.toContainText(keys);
    await page.getByRole('button', { name: 'Go to step 0: initial state' }).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(gate(page, 0)).toBeFocused();
    await expect(hint).toHaveText(keys);
    await page.keyboard.press('Tab');
    await expect(hint).not.toContainText(keys);
  });
});

test.describe('drawing', () => {
  test('angle labels stay inside their tile at any size', async ({ page }) => {
    await open(page, '1.1.RX0~1e308_RY0~-1e308_RZ0~123456789012345680000_RX0~1000000_RX0~-12345_RX0~-402.5_RX0~2.5');
    const widths = await page.locator('.cb-gate').evaluateAll(gates => gates.map(node => {
      const tile = node.querySelector('.cb-tile')!.getBoundingClientRect();
      const label = node.querySelector('.cb-angle')!.getBoundingClientRect();
      return Math.min(label.left - tile.left, tile.right - label.right);
    }));
    expect(widths).toHaveLength(7);
    for (const inset of widths) expect(inset).toBeGreaterThanOrEqual(1);
  });

  test('forced colors keep the wires and single out the current step', async ({ page }) => {
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ forcedColors: 'active', colorScheme });
      await open(page, '1.2.H0_CX0-1_T1', 1);
      const color = (selector: string, property: string) =>
        page.locator(selector).first().evaluate((node, name) => getComputedStyle(node).getPropertyValue(name), property);
      const canvas = await color('.cb-scroll', 'background-color');
      expect(await color('.cb-wire', 'background-color')).not.toBe(canvas);
      expect(await color('[data-step="3"] span', 'border-top-color')).toBe(canvas);
      expect(await color('[data-step="1"] span', 'border-top-color')).not.toBe(canvas);
      await chip(page, 'H').click();
      expect(await page.locator('.cb-slot').first().evaluate(node => getComputedStyle(node, '::after').backgroundColor)).not.toBe(canvas);
    }
  });

  test('Cancel looks like the other enabled buttons', async ({ page }) => {
    await open(page, '1.2.X0');
    await chip(page, 'H').click();
    const look = (name: string) => page.getByRole('button', { name, exact: true })
      .evaluate(node => { const { color, fontSize } = getComputedStyle(node); return { color, fontSize }; });
    expect(await look('Cancel')).toEqual(await look('Clear'));
  });

  test('playback reads no board layout while the cursor is well inside the view', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, '1.2.H0_X0_Y0', 0);
    await page.evaluate(() => {
      const counts = window as unknown as { reads: number };
      counts.reads = 0;
      for (const name of ['scrollLeft', 'clientWidth'] as const) {
        const original = Object.getOwnPropertyDescriptor(Element.prototype, name)!;
        Object.defineProperty(Element.prototype, name, {
          ...original,
          get(this: Element) { if (this.classList.contains('cb-scroll')) counts.reads++; return original.get!.call(this) as number; },
        });
      }
    });
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(slider(page)).toHaveValue('3');
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { reads: number }).reads)).toBe(0);
  });
});
