import { expect, test, type Page } from '@playwright/test';

// time is a paused fake clock, so every test chooses exactly how far a gate has moved.
// amplitudes are read from the table, which prints six decimals.
const ROUNDING = 1e-6;
const ONE_GATE = 700;

interface Frame {
  // steps applied, with the fraction of the moving gate; whole when settled.
  cursor: number;
  step: number;
  playing: boolean;
  real: number[];
  imag: number[];
  probabilities: number[];
  sum: string;
  // printed x, y, z per qubit.
  bloch: number[][];
  announcement: string;
}

declare global {
  interface Window {
    playbackTest: { read: () => Frame; frames: Frame[]; requests: number; flush: () => Promise<void> };
  }
}

function instrument() {
  const number = (text: string) => Number(text.replace('−', '-').replace(/[+i\s]/g, ''));
  const text = (root: ParentNode, selector: string) => root.querySelector(selector)?.textContent ?? '';
  const read = (): Frame => {
    const rows = [...document.querySelectorAll('.av-table tbody tr')];
    return {
      cursor: Number(document.querySelector<HTMLElement>('.cb-playhead')!.dataset.cursor),
      step: Number(document.querySelector<HTMLInputElement>('.pc input[type="range"]')!.value),
      playing: document.querySelector('.pc button[aria-label="Pause"]') !== null,
      real: rows.map(row => number(text(row, '.av-complex span:first-child'))),
      imag: rows.map(row => number(text(row, '.av-complex span:last-child'))),
      probabilities: rows.map(row => number(text(row, 'td:nth-of-type(2)'))),
      sum: text(document, '.av-table tfoot td'),
      bloch: [...document.querySelectorAll('.bs-components')].map(row =>
        [...row.querySelectorAll('i + span')].map(value => number(value.textContent ?? ''))),
      announcement: text(document, '.pc-live'),
    };
  };
  const hooks: Window['playbackTest'] = {
    read,
    frames: [],
    requests: 0,
    // react renders in message tasks, which the fake clock leaves alone.
    flush: async () => {
      for (let turn = 0; turn < 5; turn++) {
        await new Promise<void>(resolve => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => { port1.close(); resolve(); };
          port2.postMessage(null);
        });
      }
    },
  };
  window.playbackTest = hooks;
  const request = window.requestAnimationFrame;
  window.requestAnimationFrame = callback => { hooks.requests++; return request.call(window, callback); };
  // sees every commit, including one that would be replaced before the next paint.
  new MutationObserver(() => hooks.frames.push(read()))
    .observe(document.querySelector('.pg-main')!, { subtree: true, childList: true, attributes: true, characterData: true });
}

async function open(page: Page, query = '') {
  await page.clock.install({ time: 0 });
  await page.goto(`playground/${query}`);
  await page.getByRole('button', { name: 'Show table of values' }).click();
  await page.clock.pauseAt(60_000);
  await page.evaluate(instrument);
}

const read = (page: Page) => page.evaluate(async () => {
  await window.playbackTest.flush();
  return window.playbackTest.read();
});

// short slices, so the page renders many frames of each gate.
async function advance(page: Page, ms: number, slice = 50) {
  for (let left = ms; left > 0; left -= slice) {
    await page.clock.runFor(Math.min(slice, left));
    await page.evaluate(() => window.playbackTest.flush());
  }
}

// the frames committed while `act` runs.
async function record(page: Page, act: () => Promise<void>): Promise<Frame[]> {
  await page.evaluate(async () => { await window.playbackTest.flush(); window.playbackTest.frames.length = 0; });
  await act();
  return page.evaluate(async () => { await window.playbackTest.flush(); return window.playbackTest.frames; });
}

// animation frames the page asks for during `ms` of idle time.
async function requestsDuring(page: Page, ms: number) {
  const count = () => page.evaluate(() => window.playbackTest.requests);
  const before = await count();
  await page.clock.runFor(ms);
  return await count() - before;
}

const button = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Playback' }).getByRole('button', { name, exact: true });
// forced, because playwright waits for an aria-disabled button and a hurried user does not.
const press = (page: Page, name: string) => button(page, name).click({ force: true });
const slider = (page: Page) => page.getByRole('slider', { name: 'Step', exact: true });
const between = (frames: Frame[]) => frames.filter(frame => !Number.isInteger(frame.cursor));

function expectClose(actual: number[], expected: number[], tolerance = ROUNDING) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, index) => expect(Math.abs(value - expected[index])).toBeLessThanOrEqual(tolerance));
}

function expectNormalized(frame: Frame) {
  expect(frame.sum).toBe('1.000000');
  const { real, imag, probabilities } = frame;
  expectClose([probabilities.reduce((sum, value) => sum + value, 0)], [1], probabilities.length * ROUNDING);
  expectClose(probabilities, real.map((value, index) => value ** 2 + imag[index] ** 2), 3 * ROUNDING);
}

// H^t on q0, then (CX q0 to q1)^t, written out from G^t = (1 + w)/2 + (1 - w)/2 G with w = e^{iπt}.
function expectBellFrame(frame: Frame) {
  const gate = Math.min(1, Math.floor(frame.cursor));
  const t = frame.cursor - gate;
  const w = [Math.cos(Math.PI * t), Math.sin(Math.PI * t)];
  const keep = [(1 + w[0]) / 2, w[1] / 2];
  const flip = [(1 - w[0]) / 2, -w[1] / 2];
  const r = Math.SQRT1_2;
  const expected = gate === 0
    ? [[keep[0] + r * flip[0], keep[1] + r * flip[1]], [r * flip[0], r * flip[1]], [0, 0], [0, 0]]
    : [[r, 0], [r * keep[0], r * keep[1]], [0, 0], [r * flip[0], r * flip[1]]];
  expectClose(frame.real, expected.map(value => value[0]));
  expectClose(frame.imag, expected.map(value => value[1]));
}

// the spheres must show the reduced states of the very amplitudes in the table.
function expectBlochMatches({ real, imag, bloch }: Frame) {
  bloch.forEach((shown, qubit) => {
    const vector = [0, 0, 0];
    real.forEach((_, i) => {
      const bit = 1 << qubit;
      if (i & bit) return;
      const j = i | bit;
      vector[0] += 2 * (real[i] * real[j] + imag[i] * imag[j]);
      vector[1] += 2 * (real[i] * imag[j] - imag[i] * real[j]);
      vector[2] += real[i] ** 2 + imag[i] ** 2 - real[j] ** 2 - imag[j] ** 2;
    });
    expectClose(shown, vector, 6e-4);
  });
}

// easing moves fastest at 3 gates per gate time; 50 ms slices plus one 16 ms frame.
const LARGEST_MOVE = 3 * 66 / ONE_GATE;

function expectCursorMoves(frames: Frame[], direction: 1 | -1, start: number, largest = LARGEST_MOVE) {
  let previous = start;
  for (const { cursor } of frames) {
    expect((cursor - previous) * direction).toBeGreaterThanOrEqual(-1e-12);
    expect(Math.abs(cursor - previous)).toBeLessThan(largest);
    previous = cursor;
  }
}

test('every frame of the bell circuit is the exact fractional gate, in both state views', async ({ page }) => {
  await open(page);
  const frames = await record(page, async () => {
    await press(page, 'Play');
    await advance(page, 2 * ONE_GATE + 100);
  });
  for (const gate of [0, 1]) {
    expect(between(frames).filter(frame => Math.floor(frame.cursor) === gate).length).toBeGreaterThan(8);
  }
  expectCursorMoves(frames, 1, 0);
  for (const frame of frames) {
    expectNormalized(frame);
    expectBellFrame(frame);
    expectBlochMatches(frame);
  }
  const end = await read(page);
  expect(end).toMatchObject({ cursor: 2, step: 2, playing: false, probabilities: [0.5, 0, 0, 0.5] });
  // announced where playback stopped, never on the way.
  expect(between(frames).every(frame => frame.announcement === '')).toBe(true);
  expect(end.announcement).toBe('Step 2 of 2, CX q0 → q1');
});

test('every gate in the set keeps the state normalized on the way in and back out', async ({ page }) => {
  await open(page, '?c=1.2.H0_RX1~1.1_S0_CX0-1_RY0~-2.3_T1_CZ1-0_Y0_RZ1~4_Z0_X1&step=0');
  await page.getByLabel('Speed').selectOption('2');
  const start = await read(page);
  const forward = await record(page, async () => {
    await press(page, 'Play');
    await advance(page, 11 * ONE_GATE / 2 + 100, 100);
  });
  expect(await read(page)).toMatchObject({ cursor: 11, playing: false });
  const seen = new Set(between(forward).map(frame => Math.floor(frame.cursor)));
  expect(seen.size).toBe(11);
  const back = await record(page, async () => {
    for (let gate = 0; gate < 11; gate++) {
      await press(page, 'Previous step');
      await advance(page, ONE_GATE / 2 + 50, 100);
    }
  });
  expect(new Set(between(back).map(frame => Math.floor(frame.cursor))).size).toBe(11);
  expectCursorMoves(back, -1, 11, 1);
  for (const frame of [...forward, ...back]) {
    expectNormalized(frame);
    expectBlochMatches(frame);
  }
  const end = await read(page);
  expect(end.cursor).toBe(0);
  expectClose(end.real, start.real);
  expectClose(end.imag, start.imag);
});

test('pausing inside a gate holds one frame with no work left running, and play resumes from it', async ({ page }) => {
  await open(page);
  await press(page, 'Play');
  await advance(page, 300);
  await press(page, 'Pause');
  const paused = await read(page);
  expect(paused.playing).toBe(false);
  expect(paused.cursor).toBeGreaterThan(0.1);
  expect(paused.cursor).toBeLessThan(0.9);
  expectBellFrame(paused);
  expect(await requestsDuring(page, 5000)).toBe(0);
  // the live region is allowed its one message; the picture may not change.
  expect(await read(page)).toEqual(paused);

  const resumed = await record(page, async () => {
    await press(page, 'Play');
    await advance(page, 2 * ONE_GATE);
  });
  expectCursorMoves(resumed, 1, paused.cursor);
  expect(between(resumed).length).toBeGreaterThan(8);
  expect(await read(page)).toMatchObject({ cursor: 2, playing: false });
  expect(await requestsDuring(page, 5000)).toBe(0);
});

test('next and previous each move one gate, then stop', async ({ page }) => {
  await open(page);
  await expect(button(page, 'To start')).toHaveAttribute('aria-disabled', 'true');
  await expect(button(page, 'Previous step')).toHaveAttribute('aria-disabled', 'true');
  await press(page, 'Next step');
  await advance(page, 2 * ONE_GATE);
  expect(await read(page)).toMatchObject({ cursor: 1, playing: false, probabilities: [0.5, 0.5, 0, 0] });
  expect(await requestsDuring(page, 2000)).toBe(0);
  await press(page, 'Next step');
  await advance(page, ONE_GATE + 50);
  expect(await read(page)).toMatchObject({ cursor: 2, probabilities: [0.5, 0, 0, 0.5] });
  await expect(button(page, 'Next step')).toHaveAttribute('aria-disabled', 'true');
  await expect(button(page, 'To end')).toHaveAttribute('aria-disabled', 'true');
  const frames = await record(page, async () => {
    await press(page, 'Previous step');
    await advance(page, 2 * ONE_GATE);
  });
  expect(between(frames).length).toBeGreaterThan(8);
  frames.forEach(expectBellFrame);
  expect(await read(page)).toMatchObject({ cursor: 1, playing: false });
});

test('turning around inside a gate retraces it without a jump', async ({ page }) => {
  await open(page, '?c=1.2.H0_CX0-1&step=1');
  await press(page, 'Next step');
  await advance(page, 300);
  const turn = await read(page);
  expect(turn.cursor).toBeGreaterThan(1.1);
  const back = await record(page, async () => {
    await press(page, 'Previous step');
    await advance(page, 150);
  });
  expectCursorMoves(back, -1, turn.cursor);
  back.forEach(expectBellFrame);
  const again = await read(page);
  expect(again.cursor).toBeGreaterThan(1);
  expect(again.cursor).toBeLessThan(turn.cursor);
  const forward = await record(page, async () => {
    await press(page, 'Play');
    await advance(page, ONE_GATE);
  });
  expectCursorMoves(forward, 1, again.cursor);
  forward.forEach(expectBellFrame);
  expect(await read(page)).toMatchObject({ cursor: 2, playing: false });
});

test('rapid clicks count every press and leave nothing running', async ({ page }) => {
  await open(page, '?c=1.1.H0_X0_H0_Z0_H0&step=0');
  const settle = async () => { await advance(page, ONE_GATE + 50); return (await read(page)).cursor; };
  for (let click = 0; click < 3; click++) await press(page, 'Next step');
  expect(await settle()).toBe(3);
  for (const name of ['Next step', 'Next step', 'Previous step']) await press(page, name);
  expect(await settle()).toBe(4);
  for (let click = 0; click < 8; click++) await press(page, 'Next step');
  expect(await settle()).toBe(5);
  for (let click = 0; click < 9; click++) await press(page, 'Previous step');
  expect(await settle()).toBe(0);
  for (let click = 0; click < 3; click++) {
    await press(page, 'Play');
    await press(page, 'Pause');
  }
  const stopped = await read(page);
  expect(await requestsDuring(page, 3000)).toBe(0);
  expect((await read(page)).cursor).toBe(stopped.cursor);
});

test('start, end, markers and the scrubber jump at once and stop playback', async ({ page }) => {
  await open(page, '?c=1.1.H0_X0_H0_Z0_H0&step=0');
  const box = async () => (await slider(page).boundingBox())!;
  const jumps: [number, () => Promise<void>][] = [
    [5, () => press(page, 'To end')],
    [0, () => press(page, 'To start')],
    [3, () => page.getByRole('button', { name: 'Go to step 3: after H on q0' }).click()],
    [4, async () => {
      const track = await box();
      await page.mouse.click(track.x + track.width * 0.8, track.y + track.height / 2);
    }],
  ];
  for (const [target, jump] of jumps) {
    await press(page, 'To start');
    await press(page, 'Play');
    await advance(page, 300);
    const before = await read(page);
    expect(before).toMatchObject({ step: 0, playing: true });
    expect(before.cursor).toBeGreaterThan(0.1);
    const frames = await record(page, jump);
    // hovering may redraw the frame it interrupts, but nothing tweens to the target.
    expect(between(frames).filter(frame => frame.cursor !== before.cursor)).toEqual([]);
    expect(await read(page)).toMatchObject({ cursor: target, step: target, playing: false });
    expect(await requestsDuring(page, 2000)).toBe(0);
    expect((await read(page)).cursor).toBe(target);
    await expect(page.locator('.cb-step[aria-current="step"]')).toHaveText(String(target));
  }
});

test('the scrubber can be dragged both ways and follows the keyboard', async ({ page }) => {
  await open(page, '?c=1.1.H0_X0_H0_Z0_H0&step=0');
  const track = (await slider(page).boundingBox())!;
  const at = (step: number) => [track.x + track.width * (step / 5), track.y + track.height / 2] as const;
  await page.mouse.move(...at(1));
  await page.mouse.down();
  await expect(slider(page)).toHaveValue('1');
  for (const step of [2, 4, 3]) {
    await page.mouse.move(...at(step));
    await expect(slider(page)).toHaveValue(String(step));
    expect((await read(page)).cursor).toBe(step);
  }
  await page.mouse.up();
  await slider(page).press('ArrowLeft');
  expect((await read(page)).cursor).toBe(2);
  await slider(page).press('End');
  expect((await read(page)).cursor).toBe(5);
  await slider(page).press('Home');
  expect((await read(page)).cursor).toBe(0);
});

test('speed scales gate time, and changing it inside a gate does not move the state', async ({ page }) => {
  await open(page);
  for (const [speed, duration] of [['0.5', 1400], ['1', 700], ['2', 350]] as const) {
    await page.getByLabel('Speed').selectOption(speed);
    await press(page, 'To start');
    await press(page, 'Next step');
    await advance(page, duration - 50);
    expect((await read(page)).cursor).toBeLessThan(1);
    // one frame starts the timer and one may straddle the end.
    await advance(page, 100);
    expect((await read(page)).cursor).toBe(1);
  }
  await press(page, 'To start');
  await press(page, 'Play');
  await advance(page, 150);
  const before = await read(page);
  const frames = await record(page, async () => { await page.getByLabel('Speed').selectOption('0.5'); });
  expect((await read(page)).cursor).toBe(before.cursor);
  expect(frames.every(frame => frame.cursor === before.cursor && frame.playing)).toBe(true);
});

test('time spent in a hidden tab does not skip ahead', async ({ page }) => {
  await open(page);
  await press(page, 'Play');
  await advance(page, 150);
  const before = await read(page);
  await page.clock.fastForward(60_000);
  const after = await read(page);
  expect(after.playing).toBe(true);
  expect(after.cursor).toBeGreaterThanOrEqual(before.cursor);
  expect(after.cursor).toBeLessThan(1);
  expectBellFrame(after);
});

test('play at the end starts again from the initial state', async ({ page }) => {
  await open(page, '?c=1.2.H0_CX0-1');
  expect((await read(page)).cursor).toBe(2);
  const frames = await record(page, async () => {
    await press(page, 'Play');
    await advance(page, 2 * ONE_GATE + 100);
  });
  expect(frames[0]).toMatchObject({ cursor: 0, playing: true, probabilities: [1, 0, 0, 0] });
  expectCursorMoves(frames, 1, 0);
  expect(await read(page)).toMatchObject({ cursor: 2, playing: false, probabilities: [0.5, 0, 0, 0.5] });
});

test('editing during playback pauses on a whole step of the new circuit', async ({ page }) => {
  await open(page, '?c=1.2.H0_CX0-1_X0&step=0');
  await press(page, 'Play');
  await advance(page, ONE_GATE + 300);
  expect(await read(page)).toMatchObject({ step: 1, playing: true });
  await page.getByRole('button', { name: 'Add a qubit' }).click();
  expect(await read(page)).toMatchObject({
    cursor: 1, playing: false, probabilities: [0.5, 0.5, 0, 0, 0, 0, 0, 0],
  });
  expect(await requestsDuring(page, 2000)).toBe(0);

  // deleting an applied gate keeps the later gates that were applied.
  await press(page, 'Play');
  await advance(page, ONE_GATE + 300);
  expect(await read(page)).toMatchObject({ step: 2, playing: true });
  await page.locator('[data-gate-index="0"]').press('Delete');
  expect(await read(page)).toMatchObject({ cursor: 1, playing: false, probabilities: [1, 0, 0, 0, 0, 0, 0, 0] });

  await press(page, 'Play');
  await advance(page, 300);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  expect(await read(page)).toMatchObject({ cursor: 0, playing: false, probabilities: [1, 0, 0, 0, 0, 0, 0, 0] });
  await expect(button(page, 'Play')).toHaveAttribute('aria-disabled', 'true');
  expect(await requestsDuring(page, 2000)).toBe(0);
});

test('undo during playback stops it, and redo does not revive it', async ({ page }) => {
  await open(page, '?c=1.2.H0_CX0-1&step=2');
  await page.locator('[data-gate="X"]').click();
  await page.locator('.cb-slot[data-column="2"][data-qubit="1"]').click();
  await advance(page, ONE_GATE + 50);
  expect(await read(page)).toMatchObject({ cursor: 3, probabilities: [0, 0.5, 0.5, 0] });

  // interrupted inside the gate that undo takes away.
  await press(page, 'Play');
  await advance(page, 2 * ONE_GATE + 300);
  expect(await read(page)).toMatchObject({ step: 2, playing: true });
  const frames = await record(page, () => page.keyboard.press('ControlOrMeta+z'));
  frames.forEach(expectNormalized);
  const undone = await read(page);
  expect(undone).toMatchObject({ cursor: 2, playing: false, probabilities: [0.5, 0, 0, 0.5] });
  expect(await requestsDuring(page, 2000)).toBe(0);

  await page.keyboard.press('ControlOrMeta+Shift+z');
  const redone = await read(page);
  expect(redone.playing).toBe(false);
  expect(Number.isInteger(redone.cursor)).toBe(true);
  expect(await requestsDuring(page, 2000)).toBe(0);
  expect((await read(page)).cursor).toBe(redone.cursor);
});

test('reduced motion steps from state to state with no frames in between', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const stepped = await record(page, async () => {
    await press(page, 'Next step');
    await advance(page, 100);
  });
  expect(between(stepped)).toEqual([]);
  expect(await read(page)).toMatchObject({ cursor: 1, probabilities: [0.5, 0.5, 0, 0] });
  await press(page, 'Previous step');
  expect((await read(page)).cursor).toBe(0);

  const played = await record(page, async () => {
    await press(page, 'Play');
    await advance(page, 2 * ONE_GATE + 100);
  });
  expect(new Set(played.map(frame => frame.cursor))).toEqual(new Set([0, 1, 2]));
  played.forEach(expectBellFrame);
  expect((await read(page)).playing).toBe(false);

  // paused before the jump, so the jump never comes.
  await press(page, 'Play');
  await advance(page, 300);
  await press(page, 'Pause');
  expect(await requestsDuring(page, 3000)).toBe(0);
  expect(await read(page)).toMatchObject({ cursor: 0, playing: false });
});

test('turning on reduced motion during a gate drops the half-applied frame', async ({ page }) => {
  await open(page);
  await press(page, 'Play');
  await advance(page, 300);
  expect(Number.isInteger((await read(page)).cursor)).toBe(false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => (await read(page)).cursor).toBe(0);
  const frames = await record(page, () => advance(page, 2 * ONE_GATE + 100));
  expect(between(frames)).toEqual([]);
  expect(await read(page)).toMatchObject({ cursor: 2, playing: false });
});

test('shortcuts work inside the playback region', async ({ page }) => {
  await open(page);
  const region = page.getByRole('region', { name: 'Playback' });
  await region.focus();
  await page.keyboard.press('ArrowRight');
  await advance(page, ONE_GATE + 50);
  expect((await read(page)).cursor).toBe(1);
  await page.keyboard.press('ArrowLeft');
  await advance(page, ONE_GATE + 50);
  expect((await read(page)).cursor).toBe(0);
  await page.keyboard.press('End');
  expect((await read(page)).cursor).toBe(2);
  await page.keyboard.press('Home');
  expect((await read(page)).cursor).toBe(0);
  await page.keyboard.press('Space');
  await advance(page, 200);
  expect((await read(page)).playing).toBe(true);
  await page.keyboard.press('Space');
  expect((await read(page)).playing).toBe(false);

  // a focused button keeps space for itself: this one steps, it does not start playback.
  await press(page, 'To start');
  await button(page, 'Next step').focus();
  await page.keyboard.press('Space');
  await advance(page, 200);
  expect((await read(page)).playing).toBe(false);
  await advance(page, ONE_GATE);
  expect((await read(page)).cursor).toBe(1);
  // the slider has no use for space, so there it toggles.
  await slider(page).focus();
  await page.keyboard.press('Space');
  expect((await read(page)).playing).toBe(true);
  await page.keyboard.press('Space');
  expect((await read(page)).playing).toBe(false);
});

test('the same keys outside the region, or with a modifier, leave playback alone', async ({ page }) => {
  await open(page, '?c=1.2.H0_CX0-1&step=1');
  const places = [
    page.locator('main'),
    page.locator('[data-gate-index="0"]'),
    page.getByRole('listbox', { name: 'Basis states, magnitude chart' }),
    page.getByRole('group', { name: 'Turn the view of q0' }),
  ];
  for (const place of places) {
    const frames = await record(page, async () => {
      for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End', 'Space']) {
        await place.focus();
        await page.keyboard.press(key);
        await advance(page, 50);
      }
    });
    expect(frames.every(frame => frame.cursor === 1 && !frame.playing)).toBe(true);
    expect(await read(page)).toMatchObject({ cursor: 1, playing: false });
  }
  await page.getByRole('region', { name: 'Playback' }).focus();
  for (const key of ['Shift+ArrowRight', 'Control+End', 'Control+Home']) await page.keyboard.press(key);
  await advance(page, 50);
  expect(await read(page)).toMatchObject({ cursor: 1, playing: false });
});

test('the spoken step is dropped once an edit or a seek makes it untrue', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('playground/');
  const live = page.locator('.pc-live');
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await press('To end');
  await expect(live).toHaveText('Step 2 of 2, CX q0 → q1');
  await press('Clear');
  await expect(live).toHaveText('');
  await press('Undo');
  await expect(live).toHaveText('');
  await press('To start');
  await press('To end');
  await expect(live).toHaveText('Step 2 of 2, CX q0 → q1');
  await page.getByRole('slider', { name: 'Step', exact: true }).fill('1');
  await expect(live).toHaveText('');
});
