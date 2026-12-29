import { expect, test } from '@playwright/test';

// trace snapshots read scrollLeft on every element from inside the page, which would count as reads by the app.
// playwright only accepts `trace` for a whole file, so this test has its own.
test.use({ trace: 'off', contextOptions: { reducedMotion: 'no-preference' } });

test('playback reads no board layout while the cursor is well inside the view', async ({ page }) => {
  await page.goto('playground/?c=1.2.H0_X0_Y0&step=0');
  await expect(page.locator('.cb-scroll')).toBeVisible();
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
  const reads = () => page.evaluate(() => (window as unknown as { reads: number }).reads);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Step', exact: true })).toHaveValue('3');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect(await reads()).toBe(0);
  // the counter does see a read.
  await page.locator('.cb-scroll').evaluate(board => board.scrollLeft);
  expect(await reads()).toBe(1);
});
