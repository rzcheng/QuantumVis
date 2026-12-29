import { expect, test, type Browser, type Page } from '@playwright/test';

const CLIPBOARD = ['clipboard-read', 'clipboard-write'];
const FAILED = 'The shared circuit could not be opened.';
const BELL = { qubits: 'Circuit on 2 qubits', gates: ['Step 1: H on q0', 'Step 2: CX q0 → q1'] };

const slider = (page: Page) => page.getByRole('slider', { name: 'Step', exact: true });
const board = (page: Page) => page.getByRole('group', { name: /^Circuit on \d qubits?$/ });
const gates = (page: Page) => board(page).getByRole('button');
const rows = (page: Page) => page.getByRole('region', { name: 'State vector values' }).locator('tbody tr');
const copyButton = (page: Page) => page.getByRole('button', { name: 'Copy link', exact: true });
const includeStep = (page: Page) => page.getByRole('checkbox', { name: /Open at the current step/ });
const manualLink = (page: Page) => page.getByRole('textbox', { name: 'Circuit link' });
const readClipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
}

async function openShare(page: Page) {
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(copyButton(page)).toBeVisible();
}

async function copyLink(page: Page): Promise<string> {
  await page.evaluate(() => navigator.clipboard.writeText('nothing copied yet'));
  await copyButton(page).click();
  await expect(page.getByText('Link copied.', { exact: true })).toBeVisible();
  return readClipboard(page);
}

async function showTable(page: Page) {
  await page.getByRole('button', { name: 'Show table of values' }).click();
}

const amplitudes = (page: Page) => rows(page).locator('td:nth-of-type(1)');

// everything a recipient can see of the circuit and its state.
async function snapshot(page: Page) {
  return {
    qubits: await board(page).getAttribute('aria-label'),
    gates: await gates(page).evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label'))),
    step: await slider(page).inputValue(),
    state: await rows(page).allInnerTexts(),
  };
}

// a new context shares no storage, cookies or permissions with the sender.
async function inFreshContext(browser: Browser, url: string, check: (page: Page) => Promise<void>) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const errors = collectErrors(page);
    await page.goto(url);
    await check(page);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
}

function float64Bits(value: number): string {
  return new BigUint64Array(new Float64Array([value]).buffer)[0].toString(16);
}

function linkedAngles(url: string): string[] {
  const encoded = new URL(url).searchParams.get('c')!;
  return [...encoded.matchAll(/~([^_]+)/g)].map(match => float64Bits(Number(match[1])));
}

// same format as the table: six decimals, a true minus sign and no negative zero.
function amplitudeText(real: number, imag: number): string {
  const size = (value: number) => Math.abs(value).toFixed(6);
  const negative = (value: number) => value < 0 && Number(size(value)) !== 0;
  return `${negative(real) ? '−' : ''}${size(real)} ${negative(imag) ? '−' : '+'} ${size(imag)}i`;
}

test('a copied link reproduces the edited circuit, step and amplitudes in a fresh context', async ({ page, context, browser }) => {
  await context.grantPermissions(CLIPBOARD);
  await page.goto('playground/?c=1.2.RY0~0.5_CX0-1_RZ1~0.5&step=0');
  // angles typed by hand, so the link has to follow the edits instead of the opened url.
  const theta = Math.PI / 5;
  const phi = -1.2345678901234567;
  for (const [index, text] of [[0, 'pi/5'], [2, '-1.2345678901234567']] as const) {
    await gates(page).nth(index).click();
    await page.getByLabel('Angle θ').fill(text);
    await page.getByLabel('Angle θ').press('Enter');
  }
  await expect(slider(page)).toHaveValue('3');
  await showTable(page);
  // RY(θ), CX and RZ(φ) give cos(θ/2)e^{-iφ/2}|00⟩ + sin(θ/2)e^{iφ/2}|11⟩.
  const [c, s] = [Math.cos(theta / 2), Math.sin(theta / 2)];
  const expected = [
    amplitudeText(c * Math.cos(phi / 2), -c * Math.sin(phi / 2)),
    amplitudeText(0, 0),
    amplitudeText(0, 0),
    amplitudeText(s * Math.cos(phi / 2), s * Math.sin(phi / 2)),
  ];
  await expect(amplitudes(page)).toHaveText(expected);

  await openShare(page);
  const link = await copyLink(page);
  expect(linkedAngles(link)).toEqual([theta, phi].map(float64Bits));
  expect(new URL(link).searchParams.has('step')).toBe(false);
  const sent = await snapshot(page);

  await inFreshContext(browser, link, async received => {
    await showTable(received);
    // a link without a step shows the finished circuit.
    await expect(slider(received)).toHaveValue('3');
    await expect(amplitudes(received)).toHaveText(expected);
    expect(await snapshot(received)).toEqual(sent);
  });
});

test('the current step is shared only when asked, including step 0', async ({ page, context, browser }) => {
  await context.grantPermissions(CLIPBOARD);
  await page.goto('playground/?c=1.3.H0_CX0-1_CX1-2&step=1');
  await showTable(page);
  await openShare(page);
  const copied = page.getByText('Link copied.', { exact: true });
  await expect(includeStep(page)).not.toBeChecked();
  expect(new URL(await copyLink(page)).searchParams.has('step')).toBe(false);

  await includeStep(page).check();
  // the confirmation belonged to the link without a step.
  await expect(copied).toHaveCount(0);
  const atOne = await copyLink(page);
  const sent = await snapshot(page);
  await inFreshContext(browser, atOne, async received => {
    await showTable(received);
    await expect(slider(received)).toHaveValue('1');
    const half = amplitudeText(Math.SQRT1_2, 0);
    await expect(amplitudes(received).filter({ hasText: half })).toHaveCount(2);
    expect(await snapshot(received)).toEqual(sent);
  });

  // the open popover covers the page, so it is closed before stepping.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'To start', exact: true }).click();
  await openShare(page);
  await includeStep(page).check();
  const atZero = await copyLink(page);
  await inFreshContext(browser, atZero, async received => {
    await showTable(received);
    await expect(slider(received)).toHaveValue('0');
    await expect(amplitudes(received).first()).toHaveText(amplitudeText(1, 0));
    await expect(gates(received)).toHaveCount(3);
  });
});

test('angles stay bit-exact through two copies', async ({ page, context, browser }) => {
  await context.grantPermissions(CLIPBOARD);
  const angles = [0.1 + 0.2, -Math.PI, 5e-324, Number.MAX_VALUE, -0, 1 + Number.EPSILON, 2 ** 53 + 2, -1.2345678901234567e-6];
  const text = angles.map((angle, index) =>
    `R${'XYZ'[index % 3]}${index % 2}~${Object.is(angle, -0) ? '-0' : String(angle).replace('+', '')}`).join('_');
  await page.goto(`playground/?c=1.2.${text}`);
  await openShare(page);
  const first = await copyLink(page);
  expect(linkedAngles(first)).toEqual(angles.map(float64Bits));

  const other = await browser.newContext({ permissions: CLIPBOARD });
  try {
    const received = await other.newPage();
    await received.goto(first);
    await openShare(received);
    const second = await copyLink(received);
    expect(linkedAngles(second)).toEqual(angles.map(float64Bits));
    expect(second).toBe(first);
  } finally {
    await other.close();
  }
});

test('a refused clipboard offers the selected link, which works and follows the step option', async ({ page, context, browser }) => {
  // granting an empty list refuses every other permission.
  await context.grantPermissions([]);
  const errors = collectErrors(page);
  await page.goto('playground/?c=1.2.H0_S0_CX0-1&step=2');
  await showTable(page);
  const sent = await snapshot(page);
  await openShare(page);
  await copyButton(page).click();
  const field = manualLink(page);
  await expect(field).toBeFocused();
  await expect(page.getByText(/The browser did not allow copying/)).toBeVisible();
  await expect(page.getByText('Link copied.', { exact: true })).toHaveCount(0);
  const selection = await field.evaluate((input: HTMLInputElement) =>
    input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0));
  expect(selection).toBe(await field.inputValue());

  await includeStep(page).check();
  await expect(field).toHaveValue(/[?&]step=2$/);
  const link = await field.inputValue();
  await inFreshContext(browser, link, async received => {
    await showTable(received);
    await expect(slider(received)).toHaveValue('2');
    // H then S leaves (|0⟩ + i|1⟩)/√2 on q0.
    await expect(amplitudes(received).nth(1)).toHaveText(amplitudeText(0, Math.SQRT1_2));
    expect(await snapshot(received)).toEqual(sent);
  });
  expect(errors).toEqual([]);
});

test('an empty circuit survives sharing', async ({ page, context, browser }) => {
  await context.grantPermissions(CLIPBOARD);
  await page.goto('playground/?c=1.3.H0_CX0-1');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(gates(page)).toHaveCount(0);
  await openShare(page);
  await includeStep(page).check();
  const link = await copyLink(page);
  await inFreshContext(browser, link, async received => {
    await showTable(received);
    await expect(board(received)).toHaveAccessibleName('Circuit on 3 qubits');
    await expect(gates(received)).toHaveCount(0);
    await expect(slider(received)).toHaveValue('0');
    await expect(amplitudes(received)).toHaveText(
      Array.from({ length: 8 }, (_, index) => amplitudeText(index === 0 ? 1 : 0, 0)));
  });
});

// 64 operations and then their inverses in reverse, so the full circuit is the identity.
function mirroredCircuit(): string {
  const forward: { text: string; inverse: string }[] = [];
  for (let index = 0; index < 64; index += 1) {
    const qubit = index % 6;
    const other = (qubit + 1 + index % 5) % 6;
    // the longest decimals a link can carry, below 1 so they need a leading zero.
    const angle = String(0.1 + ((index * 0.6180339887498949) % 0.9));
    if (index < 6) forward.push({ text: `H${qubit}`, inverse: `H${qubit}` });
    else if (index % 4 === 3) forward.push({ text: `CX${qubit}-${other}`, inverse: `CX${qubit}-${other}` });
    else {
      const name = ['RX', 'RY', 'RZ'][index % 3];
      forward.push({ text: `${name}${qubit}~${angle}`, inverse: `${name}${qubit}~-${angle}` });
    }
  }
  return `1.6.${[...forward.map(op => op.text), ...forward.map(op => op.inverse).reverse()].join('_')}`;
}

test('a full 128-operation, 6-qubit circuit fits in a link and runs back to its start', async ({ page, context, browser }) => {
  await context.grantPermissions(CLIPBOARD);
  const encoded = mirroredCircuit();
  await page.goto(`playground/?c=${encoded}&step=64`);
  await showTable(page);
  await expect(gates(page)).toHaveCount(128);
  await expect(slider(page)).toHaveValue('64');
  const sent = await snapshot(page);
  expect(sent.state).toHaveLength(64);
  await openShare(page);
  await includeStep(page).check();
  const link = await copyLink(page);
  expect(new URL(link).searchParams.get('c')).toBe(encoded);

  await inFreshContext(browser, link, async received => {
    await showTable(received);
    await expect(gates(received)).toHaveCount(128);
    expect(await snapshot(received)).toEqual(sent);
    const start = amplitudeText(1, 0);
    await expect(amplitudes(received).first()).not.toHaveText(start);
    await received.getByRole('button', { name: 'To end', exact: true }).click();
    await expect(slider(received)).toHaveValue('128');
    await expect(amplitudes(received)).toHaveText(
      Array.from({ length: 64 }, (_, index) => amplitudeText(index === 0 ? 1 : 0, 0)));
  });
});

const markup = '<img src=x onerror="window.hostile=1"><script>window.hostile=1</script>';
const hostile: readonly { name: string; query: string; reason: string }[] = [
  { name: 'markup as the circuit', query: `c=${encodeURIComponent(markup)}`, reason: 'format this page does not support' },
  { name: 'markup as an operation', query: `c=1.2.${encodeURIComponent(markup.replaceAll('.', ''))}`, reason: 'Operation 1 ' },
  { name: 'markup as the step', query: `c=1.2.H0&step=${encodeURIComponent(markup)}`, reason: 'not a whole number' },
  { name: 'a javascript url', query: 'c=javascript:window.hostile=1', reason: 'incomplete' },
  { name: 'an oversized string', query: `c=1.6.${'H0_'.repeat(4000)}`, reason: 'too long' },
  { name: 'an oversized angle', query: `c=1.1.RX0~${'9'.repeat(3800)}`, reason: 'too large' },
  { name: '129 operations', query: `c=1.1.${Array(129).fill('H0').join('_')}`, reason: 'too many operations' },
  { name: 'a truncated percent escape', query: 'c=1.2.H0%', reason: 'Operation 1 ' },
  { name: 'an invalid percent escape', query: 'c=1.2.H0_%ZZ', reason: 'Operation 2 ' },
  { name: 'percent escapes that are not utf-8', query: 'c=%FF%C0%80', reason: 'incomplete' },
  { name: 'an escaped null', query: 'c=1.2.H0%00', reason: 'Operation 1 ' },
  { name: 'an unknown version', query: 'c=2.2.H0', reason: 'format this page does not support' },
  { name: 'an inherited property name', query: 'c=1.2.constructor', reason: 'Operation 1 ' },
  { name: 'too many qubits', query: 'c=1.7.H0', reason: 'at most 6' },
  { name: 'a target outside the circuit', query: 'c=1.2.H0_H2', reason: 'operation 2: target qubit is outside' },
  { name: 'a control outside the circuit', query: 'c=1.2.CX5-0', reason: 'control qubit is outside' },
  { name: 'a gate controlled by its own target', query: 'c=1.2.CX1-1', reason: 'must be distinct' },
  { name: 'two circuits', query: 'c=1.2.H0&c=1.2.X0', reason: 'more than one' },
  { name: 'two steps', query: 'c=1.2.H0&step=0&step=1', reason: 'more than one' },
  { name: 'an empty circuit parameter', query: 'c=', reason: 'incomplete' },
];

for (const { name, query, reason } of hostile) {
  test(`hostile link, ${name}: one readable error and a working page`, async ({ page }) => {
    const errors = collectErrors(page);
    const dialogs: string[] = [];
    page.on('dialog', dialog => { dialogs.push(dialog.message()); void dialog.dismiss(); });
    await page.goto(`playground/?${query}`);
    const alert = page.getByRole('alert');
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText(FAILED);
    await expect(alert).toContainText(reason);
    // short enough to read, so the link itself is not echoed back.
    expect((await alert.innerText()).length).toBeLessThan(250);
    await expect(page.locator('main img, main script')).toHaveCount(0);

    // the bell pair loads instead and still plays.
    await expect(board(page)).toHaveAccessibleName(BELL.qubits);
    await expect(gates(page)).toHaveCount(BELL.gates.length);
    await showTable(page);
    await page.getByRole('button', { name: 'To end', exact: true }).click();
    const half = amplitudeText(Math.SQRT1_2, 0);
    await expect(amplitudes(page)).toHaveText([half, amplitudeText(0, 0), amplitudeText(0, 0), half]);
    expect(await page.evaluate(() => 'hostile' in window)).toBe(false);
    expect(dialogs).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('a million-character link is refused with the same short error', async ({ page }) => {
  // web servers refuse a request line this long, so the page itself is served from its short address.
  await page.route(url => url.search.length > 1e6, async route => {
    await route.fulfill({ response: await route.fetch({ url: new URL(route.request().url()).origin + '/QuantumVis/playground/' }) });
  });
  await page.goto(`playground/?c=1.6.${'H0_'.repeat(350_000)}`);
  await expect(page.getByRole('alert')).toContainText('too long');
  expect((await page.getByRole('alert').innerText()).length).toBeLessThan(250);
  await expect(gates(page)).toHaveCount(BELL.gates.length);
});

test('a link copied after a broken one replaces the broken circuit', async ({ page, context, browser }) => {
  await context.grantPermissions(CLIPBOARD);
  await page.goto('playground/?c=9.9.nope&c=1.2.X0&step=x&step=2');
  await expect(page.getByRole('alert')).toContainText(FAILED);
  await openShare(page);
  await inFreshContext(browser, await copyLink(page), async received => {
    await expect(board(received)).toHaveAccessibleName(BELL.qubits);
    expect((await gates(received).evaluateAll(all => all.map(gate => gate.getAttribute('aria-label'))))).toEqual(BELL.gates);
  });
});

test('steps beyond either end open at that end', async ({ page }) => {
  for (const [step, opened] of [['99999999999999999999999', '2'], ['-3', '0']]) {
    await page.goto(`playground/?c=1.2.H0_CX0-1&step=${step}`);
    await expect(slider(page)).toHaveValue(opened);
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
});

test('section links keep edits, stay out of the copied link, and reload restores the linked circuit', async ({ page, context }) => {
  await context.grantPermissions(CLIPBOARD);
  await page.goto('playground/?c=1.3.H0_CX0-1_CX1-2&step=2');
  await showTable(page);
  const opened = await snapshot(page);
  await gates(page).nth(2).click();
  await page.keyboard.press('Delete');
  await expect(gates(page)).toHaveCount(2);
  const edited = await snapshot(page);

  await page.getByRole('link', { name: 'Lessons', exact: true }).click();
  await expect(page).toHaveURL(/step=2#lessons$/);
  expect(await snapshot(page)).toEqual(edited);
  await page.goBack();
  await expect(page).toHaveURL(/step=2$/);
  expect(await snapshot(page)).toEqual(edited);
  await page.goForward();
  await expect(page).toHaveURL(/#lessons$/);
  expect(await snapshot(page)).toEqual(edited);

  await openShare(page);
  const copied = new URL(await copyLink(page));
  expect(copied.hash).toBe('');
  expect(copied.searchParams.get('c')).toBe('1.3.H0_CX0-1');

  await page.reload();
  await showTable(page);
  await expect(gates(page)).toHaveCount(3);
  expect(await snapshot(page)).toEqual(opened);
});

test('back and forward move between two shared circuits', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('playground/?c=1.1.X0');
  await expect(gates(page)).toHaveAccessibleName('Step 1: X on q0');
  await page.goto('playground/?c=1.3.CZ2-1&step=0');
  await expect(gates(page)).toHaveAccessibleName('Step 1: CZ q2, q1');
  await page.goBack();
  await expect(gates(page)).toHaveAccessibleName('Step 1: X on q0');
  await expect(board(page)).toHaveAccessibleName('Circuit on 1 qubit');
  await expect(slider(page)).toHaveValue('1');
  await page.goForward();
  await expect(gates(page)).toHaveAccessibleName('Step 1: CZ q2, q1');
  await expect(slider(page)).toHaveValue('0');
  expect(errors).toEqual([]);
});
