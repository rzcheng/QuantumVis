import { expect, test, type Page } from '@playwright/test';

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
