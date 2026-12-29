import { expect, test, type Page } from '@playwright/test';
import { PRESETS } from '../../src/playground/model/presets';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  return errors;
}

async function bellProbabilities(page: Page) {
  await page.getByRole('button', { name: 'Show table of values' }).click();
  return page.getByRole('region', { name: 'State vector values' }).locator('tbody td:nth-of-type(2)');
}

const step = (page: Page) => page.getByRole('slider', { name: 'Step', exact: true });
const undoKey = 'ControlOrMeta+z';

test('main page links to the playground, which links back', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('./');
  await page.getByRole('link', { name: 'Open the quantum playground' }).click();
  await expect(page).toHaveURL(/\/QuantumVis\/playground\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Quantum playground' })).toBeVisible();
  await page.getByRole('link', { name: 'Recorded results' }).click();
  await expect(page).toHaveURL(/\/QuantumVis\/$/);
  await page.getByRole('navigation').getByRole('link', { name: 'Playground', exact: true }).click();
  await expect(page).toHaveURL(/\/QuantumVis\/playground\/$/);
  expect(errors).toEqual([]);
});

test('default circuit plays through to the bell state without console errors', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('playground/');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveAttribute('aria-disabled', 'true');
  const values = await bellProbabilities(page);
  await expect(values).toHaveText(['1.000000', '0.000000', '0.000000', '0.000000']);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(step(page)).toHaveValue('2');
  await expect(values).toHaveText(['0.500000', '0.000000', '0.000000', '0.500000']);
  expect(errors).toEqual([]);
});

test('unknown routes below the playground are still 404', async ({ request }) => {
  expect((await request.get('playground/')).status()).toBe(200);
  expect((await request.get('playground/missing')).status()).toBe(404);
  expect((await request.get('missing-route')).status()).toBe(404);
});

test('a shared link opens its circuit and step', async ({ page }) => {
  await page.goto('playground/?c=1.3.H0_CX0-1_CX1-2&step=1');
  await expect(page.getByRole('group', { name: 'Circuit on 3 qubits' }).getByRole('button')).toHaveCount(3);
  await expect(step(page)).toHaveValue('1');
});

test('a malformed link explains itself, can be dismissed, and leaves a working page', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('playground/?c=1.9.H0');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('The shared circuit could not be opened.');
  await expect(page.getByRole('group', { name: 'Circuit on 2 qubits' }).getByRole('button')).toHaveCount(2);
  await alert.getByRole('button', { name: 'Dismiss' }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.locator('main')).toBeFocused();
  expect(errors).toEqual([]);
});

test('an inserted gate is selected and its effect plays; undo restores the circuit', async ({ page }) => {
  await page.goto('playground/');
  const gates = page.getByRole('group', { name: 'Circuit on 2 qubits' }).getByRole('button');
  const values = await bellProbabilities(page);
  await page.locator('[data-gate="X"]').click();
  await page.locator('.cb-slot[data-column="0"][data-qubit="0"]').click();
  await expect(gates).toHaveCount(3);
  await expect(page.getByRole('heading', { name: 'X on q0' })).toBeVisible();
  await expect(step(page)).toHaveValue('1');
  await expect(values).toHaveText(['0.000000', '1.000000', '0.000000', '0.000000']);
  await page.keyboard.press(undoKey);
  await expect(gates).toHaveCount(2);
  await expect(page.getByRole('heading', { name: 'X on q0' })).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(gates).toHaveCount(3);
});

test('undo keys are left alone inside a text field', async ({ page }) => {
  await page.goto('playground/?c=1.1.RX0~0.5');
  await page.getByRole('group', { name: 'Circuit on 1 qubit' }).getByRole('button').click();
  await page.getByRole('button', { name: 'π/4', exact: true }).click();
  const angle = page.getByLabel('Angle θ');
  await expect(angle).toHaveValue('π/4');
  await angle.press(undoKey);
  await expect(angle).toHaveValue('π/4');
  await page.getByRole('button', { name: 'Undo', exact: true }).focus();
  await page.keyboard.press(undoKey);
  await expect(angle).toHaveValue('0.5000');
});

test('a crash shows a recovery action that restores the workspace', async ({ page }) => {
  // makes one call inside a component throw while it renders, then behaves again.
  await page.addInitScript(() => {
    const original = Element.prototype.scrollTo;
    let armed = true;
    Element.prototype.scrollTo = function (this: Element, ...args: unknown[]) {
      if (armed && this.classList.contains('pg-lessons')) throw new Error('forced failure');
      Reflect.apply(original, this, args);
    };
    window.addEventListener('test:disarm', () => { armed = false; });
  });
  await page.goto('playground/?c=1.3.H0');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('forced failure');
  await page.evaluate(() => window.dispatchEvent(new Event('test:disarm')));
  await alert.getByRole('button', { name: 'Start over' }).click();
  await expect(page.getByRole('group', { name: 'Circuit on 2 qubits' }).getByRole('button')).toHaveCount(2);
});

for (const width of [1600, 1280, 768, 390, 360]) {
  test(`playground fits the page at ${width}px, with six qubits and with a lesson open`, async ({ page }) => {
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('playground/');
    expect(await fits()).toBe(true);
    if (width >= 1280) {
      // stepping and both state views share one screen.
      for (const target of ['.cb-scroll', '.pc', '.bs-panel', '.av-chart']) {
        const box = (await page.locator(target).boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(900);
      }
    }
    await page.goto('playground/?c=1.6.H0_RX5~1.2_CX0-5');
    expect(await fits()).toBe(true);
    await page.getByRole('button', { name: 'Grover search' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Grover search' })).toBeVisible();
    expect(await fits()).toBe(true);
  });
}

const boardGate = (page: Page, index: number) => page.locator(`[data-gate-index="${index}"]`);
const focusRing = (page: Page) => page.evaluate(() => document.activeElement?.matches(':focus-visible'));

for (const width of [1280, 1000, 390]) {
  test(`leaving the gate settings by keyboard returns to the circuit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('playground/?c=1.2.H0_CX0-1_X1');
    const leave = async (index: number, name: string) => {
      await boardGate(page, index).focus();
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name, exact: true }).focus();
      await page.keyboard.press('Enter');
    };
    await leave(1, 'Done');
    await expect(boardGate(page, 1)).toBeFocused();
    expect(await focusRing(page)).toBe(true);
    await leave(2, 'Remove');
    await expect(boardGate(page, 1)).toBeFocused();
    await leave(0, 'Remove');
    await expect(boardGate(page, 0)).toBeFocused();
    await leave(0, 'Remove');
    await expect(page.locator('.cb-chip').first()).toBeFocused();
  });
}

test('undo and redo keys keep focus on the circuit', async ({ page }) => {
  await page.goto('playground/');
  await page.locator('[data-gate="H"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cb-slot:focus')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(boardGate(page, 2)).toBeFocused();
  await page.keyboard.press(undoKey);
  await expect(boardGate(page, 1)).toBeFocused();

  // the moved gate keeps focus when undo puts it back.
  await boardGate(page, 0).focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(boardGate(page, 1)).toBeFocused();
  await page.keyboard.press(undoKey);
  await expect(boardGate(page, 0)).toBeFocused();
  await expect(boardGate(page, 0)).toHaveAccessibleName('Step 1: H on q0');

  await boardGate(page, 1).focus();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press(undoKey);
  await expect(boardGate(page, 1)).toBeFocused();

  // a control in the settings goes away with its gate.
  await page.goto('playground/?c=1.1.H0');
  await page.locator('[data-gate="RX"]').click();
  await page.locator('.cb-slot[data-column="1"]').click();
  await page.getByRole('button', { name: 'π/4', exact: true }).press('Enter');
  await page.keyboard.press(undoKey);
  await expect(page.getByRole('button', { name: 'π/4', exact: true })).toBeFocused();
  await page.keyboard.press(undoKey);
  await expect(boardGate(page, 0)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(boardGate(page, 0)).toBeFocused();
});

for (const lesson of [false, true]) {
  test(`gate settings are a few tab stops from the gate at 1280px${lesson ? ' with a lesson open' : ''}`, async ({ page }) => {
    await page.goto('playground/?c=1.3.RX0~1_CX0-1');
    if (lesson) await page.getByRole('button', { name: 'Bell states' }).click();
    await boardGate(page, 0).focus();
    await page.keyboard.press('Enter');
    const jump = page.getByRole('button', { name: 'Go to gate details' });
    for (let stop = 0; stop < 3 && !await jump.evaluate(item => item === document.activeElement); stop++) {
      await page.keyboard.press('Tab');
    }
    await expect(jump).toBeFocused();
    await expect(jump).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeFocused();
  });
}

for (const [width, height] of [[320, 256], [640, 360], [390, 844], [768, 900], [1280, 900]] as const) {
  test(`the playback bar never covers a focused control at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('playground/?c=1.6.RX0~1_CX0-5_H1_H2');
    // how far the bar overlaps the focused element, unless that element is in the bar.
    const covered = () => page.evaluate(() => {
      const bar = document.querySelector('.pg-playback')!;
      const active = document.activeElement!;
      if (active === document.body || bar.contains(active) || !document.querySelector('.pg-main')!.contains(active)) return null;
      const focus = (active.closest('label') ?? active).getBoundingClientRect();
      const box = bar.getBoundingClientRect();
      const overlap = Math.min(focus.bottom, box.bottom) - Math.max(focus.top, box.top);
      return overlap > 1 ? `${active.getAttribute('aria-label') ?? active.textContent}: ${Math.round(overlap)}px` : null;
    });
    const hidden: string[] = [];
    for (const [start, key] of [['.wordmark', 'Tab'], ['footer a', 'Shift+Tab']] as const) {
      await page.locator(start).first().focus();
      for (let stop = 0; stop < 45; stop++) {
        await page.keyboard.press(key);
        const found = await covered();
        if (found) hidden.push(`${key} ${found}`);
      }
    }
    expect(hidden).toEqual([]);
    const share = (await page.locator('.pg-playback').boundingBox())!.height / height;
    const sticky = await page.locator('.pg-playback').evaluate(bar => getComputedStyle(bar).position === 'sticky');
    if (sticky) expect(share).toBeLessThan(0.2);
  });
}

test('focus outlines fit inside the lesson scroll area', async ({ page }) => {
  await page.goto('playground/');
  await page.getByRole('button', { name: 'Bell states' }).click();
  await page.keyboard.press('Tab');
  for (const name of ['Next', 'All lessons', 'Reload circuit']) {
    const control = page.getByRole('button', { name, exact: true });
    await control.focus();
    const room = await control.evaluate(element => {
      const scroller = element.closest('.pg-lessons')!.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return Math.min(scroller.right - box.right, box.left - scroller.left, scroller.bottom - box.bottom, box.top - scroller.top);
    });
    // a 2px outline, 4px out.
    expect(room, name).toBeGreaterThanOrEqual(6);
  }
});

test('bloch spheres stay large on wide screens', async ({ page }) => {
  const ball = async (width: number, circuit: string) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`playground/?c=1.${circuit}`);
    return (await page.locator('.bs-ball').first().boundingBox())!.width;
  };
  for (const circuit of ['3.H0_CX0-1_CX1-2', '5.H0', '6.H0']) {
    const narrow = await ball(768, circuit);
    for (const width of [1280, 1600]) expect(await ball(width, circuit)).toBeGreaterThan(Math.max(narrow, 180));
  }
});

for (const width of [768, 390]) {
  test(`selecting a gate moves playback down only by its controls at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('playground/?c=1.2.RX0~0.5_CX0-1');
    const top = async () => (await page.locator('.pg-playback').boundingBox())!.y;
    const before = await top();
    await boardGate(page, 1).click();
    expect(await top() - before).toBeLessThan(230);
    await expect(page.locator('.gi-matrix')).toBeHidden();
    await boardGate(page, 0).click();
    expect(await top() - before).toBeLessThan(340);
    await page.getByRole('button', { name: 'Show matrix' }).click();
    await expect(page.locator('.gi-matrix')).toBeVisible();
  });
}

test('a lesson stays readable while a gate is edited', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('playground/');
  await page.getByRole('button', { name: 'Bell states' }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await boardGate(page, 0).click();
  const [lessons, details] = await Promise.all(['.pg-lessons', '.pg-gate'].map(async item => (await page.locator(item).boundingBox())!.height));
  expect(details).toBeLessThan(0.55 * lessons);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Show matrix' })).toHaveCount(0);
});

for (const width of [1280, 1100, 768, 390]) {
  test(`a toolbar message does not move the circuit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('playground/');
    const top = async () => (await page.locator('.cb-scroll').boundingBox())!.y;
    const before = await top();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    const notice = page.getByText('Cleared 2 gates. Undo restores them.');
    await expect(notice).toBeVisible();
    expect(await top()).toBe(before);
    // it gives the line back as soon as a gate is being placed.
    if (width < 1280) {
      const [message, hint] = await Promise.all([notice, page.locator('.cb-hint')].map(async item => (await item.boundingBox())!));
      expect(message).toEqual(hint);
      await page.locator('[data-gate="H"]').click();
      await expect(notice).toHaveCSS('opacity', '0');
      await page.locator('.cb-cancel').click();
    }
  });
}

for (const width of [1280, 1366, 1440, 1600]) {
  test(`a toolbar message of two lines does not move the circuit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('playground/');
    const top = async () => (await page.locator('.cb-scroll').boundingBox())!.y;
    const before = await top();
    for (const { name } of PRESETS) {
      await page.getByRole('button', { name: 'Presets', exact: true }).click();
      await page.getByRole('list', { name: 'Preset circuits' }).getByRole('button', { name }).click();
      expect(await top(), name).toBe(before);
    }
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    expect(await top()).toBe(before);
  });
}

test('page copy limits the cpu comparison to whole gates', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('playground/');
    await expect(page.locator('.pg-intro')).toContainText('compare the simulator with the Python CPU backend after each whole gate');
    const note = page.getByText('not covered by the CPU check');
    await expect(note).toHaveCount(1);
    // on a phone it is not part of the pinned bar.
    await expect(page.locator('.pg-playback').getByText('not covered by the CPU check')).toHaveCount(width === 1280 ? 1 : 0);
  }
});
