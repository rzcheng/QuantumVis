import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { encodeCircuit } from '../../src/playground/model/share';
import type { GateName } from '../../src/playground/types';

type Vector = readonly [number, number, number];
type Point = readonly [number, number];

interface CircuitCase {
  readonly id: string;
  readonly num_qubits: number;
  readonly operations: readonly (readonly [GateName, number, number | null, number | null])[];
  readonly steps: readonly number[];
  readonly states: readonly { readonly real: number[]; readonly imag: number[]; readonly probabilities: number[] }[];
}

const { circuit_cases: cases } = JSON.parse(readFileSync('tests/fixtures/cpu-reference.json', 'utf8')) as {
  circuit_cases: CircuitCase[];
};

const CARDINAL: readonly { ket: string; circuit: string; vector: Vector }[] = [
  { ket: '|0⟩', circuit: '1.1.', vector: [0, 0, 1] },
  { ket: '|1⟩', circuit: '1.1.X0', vector: [0, 0, -1] },
  { ket: '|+⟩', circuit: '1.1.H0', vector: [1, 0, 0] },
  { ket: '|−⟩', circuit: '1.1.X0_H0', vector: [-1, 0, 0] },
  { ket: '|+i⟩', circuit: '1.1.H0_S0', vector: [0, 1, 0] },
  { ket: '|−i⟩', circuit: '1.1.H0_S0_Z0', vector: [0, -1, 0] },
];
// q0, q1 and q2 along x, y and z, so the three tips show the whole camera frame.
const AXES_CIRCUIT = '1.3.H0_H1_S1';
const AXES: readonly Vector[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const START = { azimuth: Math.PI / 6, elevation: Math.PI / 9 };
const KEY_STEP = Math.PI / 24;

const number = (text: string) => Number(text.replace('−', '-'));
const open = (page: Page, circuit: string, step?: number) => (
  page.goto(`playground/?c=${circuit}${step === undefined ? '' : `&step=${step}`}`)
);
const sphere = (page: Page, qubit: number) => page.getByRole('img', { name: `Bloch sphere for q${qubit}:` });
const stage = (page: Page, qubit: number) => page.getByRole('group', { name: `Turn the view of q${qubit}` });

// orthographic camera written out here, not imported: right, then up, as fractions of the radius.
function screen([x, y, z]: Vector, { azimuth, elevation }: typeof START): Point {
  return [
    y * Math.cos(azimuth) - x * Math.sin(azimuth),
    z * Math.cos(elevation) - Math.sin(elevation) * (x * Math.cos(azimuth) + y * Math.sin(azimuth)),
  ];
}

// rendered geometry in screen pixels, y up, relative to the centre of the ball.
async function drawn(image: Locator) {
  return image.evaluate(svg => {
    const outline = svg.querySelector('.bs-outline')!.getBoundingClientRect();
    const [cx, cy] = [outline.x + outline.width / 2, outline.y + outline.height / 2];
    const centre = (element: Element) => {
      const box = element.getBoundingClientRect();
      return [box.x + box.width / 2 - cx, cy - box.y - box.height / 2] as const;
    };
    const cone = svg.querySelector<SVGPathElement>('path.bs-cone');
    const apex = svg.querySelector('.bs-apex');
    let tip: readonly [number, number] | null = apex && centre(apex);
    if (cone) {
      const point = cone.getPointAtLength(0).matrixTransform(cone.getScreenCTM()!);
      tip = [point.x - cx, cy - point.y];
    }
    const marker = svg.querySelector('.bs-zero');
    return {
      radius: outline.width / 2,
      tip,
      marker: marker && centre(marker),
      equator: Array.from(svg.querySelectorAll('.bs-equator'), path => path.getAttribute('d')),
      labels: Array.from(svg.querySelectorAll('text'), text => ({
        ket: text.textContent ?? '',
        at: centre(text),
        brightness: (getComputedStyle(text).fill.match(/\d+/g) ?? []).map(Number).reduce((sum, value) => sum + value, 0),
      })),
    };
  });
}

async function tipOf(image: Locator): Promise<Point> {
  const { tip, radius } = await drawn(image);
  if (!tip) throw new Error('no arrow tip drawn');
  return [tip[0] / radius, tip[1] / radius];
}

function expectPoint(actual: Point, expected: Point, tolerance = 0.01) {
  expect(Math.hypot(actual[0] - expected[0], actual[1] - expected[1]),
    `(${actual.join(', ')}) should be at (${expected.join(', ')})`).toBeLessThan(tolerance);
}

async function expectReadout(page: Page, qubit: number, vector: Vector, length: string) {
  const readout = page.locator('.bs-sphere').nth(qubit).locator('.bs-readout');
  const text = vector.map(value => {
    const digits = Math.abs(value).toFixed(3);
    return value < 0 && Number(digits) !== 0 ? `−${digits}` : digits;
  });
  await expect(readout.locator('.bs-components > span')).toHaveText([`x${text[0]}`, `y${text[1]}`, `z${text[2]}`]);
  await expect(readout.locator('.bs-length')).toHaveText(`length ${length}`);
  await expect(sphere(page, qubit)).toHaveAccessibleName(
    new RegExp(`: x ${text[0]}, y ${text[1]}, z ${text[2]}, length ${length}(, entangled)?$`));
}

async function expectView(page: Page, view: typeof START) {
  await expect(async () => {
    for (const [qubit, axis] of AXES.entries()) expectPoint(await tipOf(sphere(page, qubit)), screen(axis, view));
  }).toPass({ timeout: 3000 });
  const frames = await Promise.all(AXES.map((_, qubit) => drawn(sphere(page, qubit))));
  expect(frames[1].equator).toEqual(frames[0].equator);
  expect(frames[2].equator).toEqual(frames[0].equator);
}

test('cardinal states point at their labelled axis end in a right-handed frame', async ({ page }) => {
  const tips = new Map<string, Point>();
  let labels: Awaited<ReturnType<typeof drawn>>['labels'] = [];
  for (const { ket, circuit, vector } of CARDINAL) {
    await open(page, circuit);
    await expectReadout(page, 0, vector, '1.000');
    const tip = await tipOf(sphere(page, 0));
    expectPoint(tip, screen(vector, START));
    tips.set(ket, tip);
    const frame = await drawn(sphere(page, 0));
    labels = frame.labels;
    expect(labels.map(label => label.ket).sort()).toEqual(CARDINAL.map(item => item.ket).sort());
    const distance = (at: Point) => Math.hypot(at[0] - tip[0] * frame.radius, at[1] - tip[1] * frame.radius);
    const nearest = labels.reduce((best, label) => distance(label.at) < distance(best.at) ? label : best);
    expect(nearest.ket).toBe(ket);
  }
  // right × up is the direction to the viewer, so the dimmer labels fix the handedness of the drawn axes.
  const [x, y, z] = ['|+⟩', '|+i⟩', '|0⟩'].map(ket => tips.get(ket)!);
  const towardViewer = [y[0] * z[1] - z[0] * y[1], z[0] * x[1] - x[0] * z[1], x[0] * y[1] - y[0] * x[1]];
  const brightness = (ket: string) => labels.find(label => label.ket === ket)!.brightness;
  for (const [axis, [positive, negative]] of [['|+⟩', '|−⟩'], ['|+i⟩', '|−i⟩'], ['|0⟩', '|1⟩']].entries()) {
    expect(Math.abs(towardViewer[axis])).toBeGreaterThan(0.1);
    expect(Math.sign(brightness(positive) - brightness(negative))).toBe(Math.sign(towardViewer[axis]));
  }
});

test('a tilted state and a partly entangled pair are drawn at their true direction and length', async ({ page }) => {
  await open(page, '1.1.RY0~1.1_RZ0~0.7');
  const tilted: Vector = [Math.sin(1.1) * Math.cos(0.7), Math.sin(1.1) * Math.sin(0.7), Math.cos(1.1)];
  await expectReadout(page, 0, tilted, '1.000');
  expectPoint(await tipOf(sphere(page, 0)), screen(tilted, START));

  // cos(π/3)|00⟩ + sin(π/3)|11⟩ leaves each qubit at z = cos(2π/3).
  await open(page, `1.2.RY0~${2 * Math.PI / 3}_CX0-1`);
  for (const qubit of [0, 1]) {
    await expectReadout(page, qubit, [0, 0, -0.5], '0.500');
    expectPoint(await tipOf(sphere(page, qubit)), screen([0, 0, -0.5], START));
  }
});

test('maximally entangled qubits have length 0 and a centre marker; a separate qubit keeps its arrow', async ({ page }) => {
  await open(page, '1.3.H0_CX0-1_H2');
  for (const qubit of [0, 1]) {
    await expectReadout(page, qubit, [0, 0, 0], '0.000');
    await expect(sphere(page, qubit)).toHaveAccessibleName(/, entangled$/);
    await expect(sphere(page, qubit).locator('.bs-zero-dot')).toBeVisible();
    const { marker, tip } = await drawn(sphere(page, qubit));
    expect(tip).toBeNull();
    expect(Math.hypot(...marker!)).toBeLessThan(0.5);
  }
  await expectReadout(page, 2, [1, 0, 0], '1.000');
  expect((await drawn(sphere(page, 2))).marker).toBeNull();
  expectPoint(await tipOf(sphere(page, 2)), screen([1, 0, 0], START));
  await expect(page.locator('.bs-explain')).toHaveText('Shorter than 1: q0 and q1 are each entangled with the rest.');
});

test('dragging one sphere turns every sphere with the pointer, and reset restores the view', async ({ page }) => {
  await open(page, AXES_CIRCUIT);
  await expectView(page, START);
  const { radius } = await drawn(sphere(page, 1));
  const box = (await stage(page, 1).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const [right, down] = [Math.round(radius * 0.6), Math.round(radius * 0.3)];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + right, y + down, { steps: 6 });
  // the near side follows the pointer: one radius of travel is one radian.
  const turned = { azimuth: START.azimuth - right / radius, elevation: START.elevation + down / radius };
  await expectView(page, turned);
  await page.mouse.up();
  await page.mouse.move(x - right, y - down, { steps: 3 });
  await expectView(page, turned);
  // the camera moved, not the state.
  await expectReadout(page, 0, [1, 0, 0], '1.000');
  await expectReadout(page, 1, [0, 1, 0], '1.000');
  await page.getByRole('button', { name: 'Reset view' }).click();
  await expectView(page, START);
});

test('arrow keys turn every sphere, stop at the pole, and home restores the view', async ({ page }) => {
  await open(page, AXES_CIRCUIT);
  const focused = stage(page, 2);
  await focused.focus();
  for (let press = 0; press < 3; press++) await page.keyboard.press('ArrowRight');
  await expectView(page, { ...START, azimuth: START.azimuth - 3 * KEY_STEP });
  for (let press = 0; press < 5; press++) await page.keyboard.press('ArrowLeft');
  await expectView(page, { ...START, azimuth: START.azimuth + 2 * KEY_STEP });
  await page.keyboard.press('ArrowUp');
  await expectView(page, { azimuth: START.azimuth + 2 * KEY_STEP, elevation: START.elevation - KEY_STEP });
  for (let press = 0; press < 14; press++) await page.keyboard.press('ArrowDown');
  await expectView(page, { azimuth: START.azimuth + 2 * KEY_STEP, elevation: Math.PI / 2 });
  await page.keyboard.press('Home');
  await expectView(page, START);
  await expect(focused).toBeFocused();
});

test('bar heights read correctly against the axis as magnitude and as probability', async ({ page }) => {
  // unequal product state: every basis state has its own height.
  await open(page, `1.2.RY0~${2 * Math.PI / 3}_RY1~0.9`);
  const [a1, b1] = [0.75, Math.sin(0.45) ** 2];
  const probabilities = [(1 - a1) * (1 - b1), a1 * (1 - b1), (1 - a1) * b1, a1 * b1];
  const measure = () => page.locator('.av-chart').evaluate(chart => {
    const middle = (text: string) => {
      const tick = Array.from(chart.querySelectorAll('.av-axis span')).find(span => span.textContent === text)!;
      const box = tick.getBoundingClientRect();
      return box.y + box.height / 2;
    };
    const [zero, one] = [middle('0'), middle('1')];
    return {
      pixels: zero - one,
      bars: Array.from(chart.querySelectorAll('.av-bar'), bar => {
        const box = bar.getBoundingClientRect();
        return { height: box.height, top: zero - box.top };
      }),
    };
  });
  const expectBars = async (values: readonly number[]) => {
    const { pixels, bars } = await measure();
    expect(pixels).toBeGreaterThan(100);
    expect(bars).toHaveLength(values.length);
    values.forEach((value, index) => {
      expect(Math.abs(bars[index].height - value * pixels), `height of bar ${index}`).toBeLessThan(1.5);
      expect(Math.abs(bars[index].top - value * pixels), `top of bar ${index}`).toBeLessThan(1.5);
    });
  };
  const magnitude = page.getByRole('radio', { name: /^Magnitude/ });
  const probability = page.getByRole('radio', { name: /^Probability/ });
  await expect(magnitude).toBeChecked();
  await expectBars(probabilities.map(Math.sqrt));
  await page.locator('.av-scale label', { hasText: 'Probability' }).click();
  await expect(probability).toBeChecked();
  await expectBars(probabilities);
  await page.locator('.av-scale label', { hasText: 'Magnitude' }).click();
  await expect(magnitude).toBeChecked();
  await expectBars(probabilities.map(Math.sqrt));
});

test('phase dials and the phase key point counterclockwise at the phase', async ({ page }) => {
  // t, s and z on q0, q1 and q2 give basis state k the phase kπ/4.
  await open(page, '1.3.H0_H1_H2_T0_S1_Z2');
  const angles = (lines: Locator) => lines.evaluateAll(elements => elements.map(element => {
    const line = element as SVGLineElement;
    const matrix = line.getScreenCTM()!;
    const from = new DOMPoint(line.x1.baseVal.value, line.y1.baseVal.value).matrixTransform(matrix);
    const to = new DOMPoint(line.x2.baseVal.value, line.y2.baseVal.value).matrixTransform(matrix);
    return Math.atan2(from.y - to.y, to.x - from.x);
  }));
  const expectAngle = (actual: number, expected: number) => (
    expect(Math.cos(actual - expected), `${actual} should be ${expected}`).toBeGreaterThan(Math.cos(0.01))
  );
  const dials = await angles(page.locator('.av-column .av-hand'));
  expect(dials).toHaveLength(8);
  dials.forEach((angle, index) => expectAngle(angle, index * Math.PI / 4));

  const texts = ['0.0000π', '0.2500π', '0.5000π', '0.7500π', '1.0000π', '−0.7500π', '−0.5000π', '−0.2500π'];
  const labelled = new Map([[0, '0'], [2, 'π/2'], [4, 'π'], [6, '−π/2']]);
  const key = page.getByRole('img', { name: /^Phase key/ });
  const phase = page.locator('.av-values > div', { hasText: 'Phase' }).locator('dd');
  await page.getByRole('listbox', { name: /^Basis states/ }).focus();
  await page.keyboard.press('Home');
  for (const [index, text] of texts.entries()) {
    await expect(phase).toHaveText(text);
    const [angle] = await angles(key.locator('.av-wheel-hand'));
    expectAngle(angle, index * Math.PI / 4);
    const label = labelled.get(index);
    if (label) {
      const hub = (await key.locator('.av-wheel-hub').boundingBox())!;
      const box = (await key.getByText(label, { exact: true }).boundingBox())!;
      const toLabel = Math.atan2(hub.y + hub.height / 2 - box.y - box.height / 2, box.x + box.width / 2 - hub.x - hub.width / 2);
      expect(Math.cos(toLabel - angle)).toBeGreaterThan(0.98);
    }
    await page.keyboard.press('ArrowRight');
  }
});

const showTable = (page: Page) => page.getByRole('button', { name: 'Show table of values' }).click();
const table = (page: Page) => page.getByRole('region', { name: 'State vector values' });
const rows = (page: Page) => table(page).locator('tbody tr');

// equal at the displayed precision: half a unit in the last place, plus the 1e-12 amplitude tolerance.
function expectShown(text: string, expected: number, digits: number, period?: number) {
  expect(text).toMatch(new RegExp(`^−?\\d+\\.\\d{${digits}}$`));
  let difference = Math.abs(number(text) - expected);
  if (period) difference = Math.min(difference, Math.abs(period - difference));
  expect(difference, `${text} should show ${expected}`).toBeLessThanOrEqual(0.5 * 10 ** -digits + 1e-12);
}

for (const [id, step] of [
  ['bell', 2], ['ghz-3', 3], ['short-1-0', 16], ['short-3-1', 7], ['short-4-0', 16], ['short-6-1', 11],
  ['long-5-2', 128], ['long-6-0', 128],
] as const) {
  test(`table and spheres show the cpu backend state for ${id} at step ${step}`, async ({ page }) => {
    const item = cases.find(candidate => candidate.id === id)!;
    const { real, imag, probabilities } = item.states[item.steps.indexOf(step)];
    await open(page, encodeCircuit({
      numQubits: item.num_qubits,
      operations: item.operations.map(([name, target, control, angle]) => ({ name, target, control, angle })),
    }), step);
    await showTable(page);
    await expect(rows(page)).toHaveCount(real.length);
    const cells = await rows(page).evaluateAll(elements => elements.map(row => (
      Array.from(row.children, cell => (cell.textContent ?? '').trim())
    )));
    cells.forEach(([basis, amplitude, probability, phase], index) => {
      expect(basis).toBe(`|${index.toString(2).padStart(item.num_qubits, '0')}⟩`);
      const [, re, sign, im] = /^(\S+) ([+−]) (\S+)i$/.exec(amplitude) ?? [];
      expectShown(re, real[index], 6);
      expectShown(sign === '−' ? `−${im}` : im, imag[index], 6);
      expectShown(probability, probabilities[index], 6);
      if (Math.hypot(real[index], imag[index]) < 1e-12) expect(phase).toBe('–undefined');
      else {
        expect(phase).toMatch(/π$/);
        expectShown(phase.slice(0, -1), Math.atan2(imag[index], real[index]) / Math.PI, 4, 2);
      }
    });
    await expect(table(page).locator('tfoot td').first()).toHaveText('1.000000');

    for (let qubit = 0; qubit < item.num_qubits; qubit++) {
      const [x, y, z] = [0, 0, 0].map(() => ({ sum: 0 }));
      for (let low = 0; low < real.length; low++) {
        if (low & (1 << qubit)) continue;
        const high = low | (1 << qubit);
        x.sum += 2 * (real[low] * real[high] + imag[low] * imag[high]);
        y.sum += 2 * (real[low] * imag[high] - imag[low] * real[high]);
        z.sum += probabilities[low] - probabilities[high];
      }
      const shown = await page.locator('.bs-sphere').nth(qubit).locator('.bs-components > span > span').allTextContents();
      expect(shown).toHaveLength(3);
      [x.sum, y.sum, z.sum].forEach((value, axis) => expectShown(shown[axis], value, 3));
    }
  });
}

test('six qubits can hide zero rows, and the count follows the state', async ({ page }) => {
  await open(page, '1.6.H0_CX0-5_H3_T0_T0_T0_T0_H0');
  await showTable(page);
  const slider = page.getByRole('slider', { name: 'Step', exact: true });
  const bases = () => rows(page).getByRole('rowheader');
  await slider.fill('3');
  await expect(rows(page)).toHaveCount(64);
  await expect(table(page).locator('..')).toContainText('Showing all 64 rows, 60 zero');
  const hide = page.getByRole('checkbox', { name: 'Hide zero rows' });
  await hide.check();
  await expect(bases()).toHaveText(['|000000⟩', '|001000⟩', '|100001⟩', '|101001⟩']);
  await expect(table(page).locator('..')).toContainText('60 of 64 rows hidden');
  await expect(table(page).locator('tfoot')).toContainText('1.000000');
  await slider.fill('0');
  await expect(bases()).toHaveText(['|000000⟩']);
  await expect(table(page).locator('..')).toContainText('63 of 64 rows hidden');
  await slider.fill('8');
  await expect(rows(page)).toHaveCount(8);
  await expect(table(page).locator('..')).toContainText('56 of 64 rows hidden');
  await hide.uncheck();
  await expect(rows(page)).toHaveCount(64);
  // sixteen rows fit, so nothing is hidden there.
  await open(page, '1.4.H0');
  await showTable(page);
  await expect(rows(page)).toHaveCount(16);
  await expect(hide).toHaveCount(0);
});

test('a cancelled amplitude has no phase, while a tiny real one keeps its phase', async ({ page }) => {
  const column = (index: number) => page.getByRole('listbox', { name: /^Basis states/ }).getByRole('option').nth(index);
  const phase = page.locator('.av-values > div', { hasText: 'Phase' }).locator('dd');
  // h t⁴ h is x up to rounding, so |0⟩ keeps a residue near 1e-16.
  await open(page, '1.1.H0_T0_T0_T0_T0_H0');
  await showTable(page);
  await expect(rows(page).first().locator('td')).toHaveText(['0.000000 + 0.000000i', '0.000000', '–undefined']);
  await expect(phase).toHaveText('–undefined');
  await expect(phase.locator('[aria-hidden]')).toHaveText('–');
  await expect(column(0)).toHaveAccessibleName(/phase undefined$/);
  await expect(column(0).locator('.av-hand, .av-bar')).toHaveCount(0);
  await expect(column(0).locator('.av-undefined')).toHaveCount(1);
  await expect(page.locator('.av-wheel-hand')).toHaveCount(0);
  await expect(column(1).locator('.av-hand')).toHaveCount(1);

  // rx(2e-6) leaves −1e-6 i on |1⟩: probability rounds to 0 but the phase is real.
  await open(page, '1.1.RX0~0.000002');
  await showTable(page);
  await expect(rows(page).nth(1).locator('td')).toHaveText(['0.000000 − 0.000001i', '0.000000', '−0.5000π']);
  await expect(column(1).locator('.av-hand')).toHaveCount(1);
});

test('axis labels never touch the outline of the ball', async ({ page }) => {
  for (const [circuit, width] of [['1.1.H0', 1280], ['1.2.H0_CX0-1', 1280], ['1.3.H0_CX0-1', 1280], ['1.6.H0', 1280], ['1.2.H0', 390]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, circuit);
    const crossing = await page.locator('.bs-svg').evaluateAll(drawings => drawings.flatMap(svg => {
      const ball = svg.querySelector('.bs-outline')!.getBoundingClientRect();
      const [cx, cy, radius] = [ball.x + ball.width / 2, ball.y + ball.height / 2, ball.width / 2];
      return Array.from(svg.querySelectorAll('text'), text => {
        const box = text.getBoundingClientRect();
        // the line box is taller than the glyphs, so only the middle half is compared.
        const [top, bottom] = [box.y + box.height / 4 - cy, box.bottom - box.height / 4 - cy];
        const [left, right] = [box.x - cx, box.right - cx];
        const nearest = Math.hypot(left > 0 ? left : right < 0 ? right : 0, top > 0 ? top : bottom < 0 ? bottom : 0);
        const farthest = Math.hypot(Math.max(-left, right), Math.max(-top, bottom));
        return nearest < radius + 2 && farthest > radius - 2 ? text.textContent : null;
      }).filter(label => label !== null);
    }));
    expect(crossing, `${circuit} at ${width}`).toEqual([]);
  }
});

test('values of neighbouring qubits are clearly further apart than values of one qubit', async ({ page }) => {
  for (const [circuit, width] of [['1.3.H0_CX0-1_CX1-2', 1280], ['1.6.H0', 1280], ['1.3.H0', 1600], ['1.2.H0', 390]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, circuit);
    const boxes = await page.locator('.bs-readout').evaluateAll(readouts => readouts.map(readout => {
      const text = Array.from(readout.querySelectorAll('.bs-name > *, .bs-components span > *'), part => part.getBoundingClientRect());
      return { left: Math.min(...text.map(box => box.left)), right: Math.max(...text.map(box => box.right)), top: text[0].top };
    }));
    for (const [index, box] of boxes.slice(1).entries()) {
      if (Math.abs(box.top - boxes[index].top) < 5) expect(box.left - boxes[index].right).toBeGreaterThanOrEqual(24);
    }
  }
});

test('nothing below the spheres moves when the entanglement sentence changes', async ({ page }) => {
  for (const [circuit, last] of [['1.3.H0_CX0-1_CX1-2', 3], ['1.4.H0_CX0-1_CX1-2', 3], ['1.6.H0_CX0-1_CX1-2_CX2-3_CX3-4', 5]] as const) {
    for (const width of [360, 390, 480, 560, 768, 1100, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, circuit, 0);
      const slider = page.getByRole('slider', { name: 'Step', exact: true });
      const heights: number[] = [];
      for (let step = 0; step <= last; step++) {
        await slider.fill(String(step));
        await expect(slider).toHaveValue(String(step));
        heights.push((await page.locator('.bs-panel').boundingBox())!.height);
      }
      expect(new Set(heights).size, `${circuit} at ${width}: ${heights.join(', ')}`).toBe(1);
    }
  }
});

test('the basis state picker stays inside the amplitude panel', async ({ page }) => {
  for (const circuit of ['1.1.H0', '1.2.H0', '1.3.H0', '1.4.H0', '1.6.H0']) {
    await open(page, circuit);
    for (const width of [360, 390, 760, 768, 1100, 1140, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.locator('.av-view').evaluate(view => {
        const edge = view.getBoundingClientRect().right;
        return Math.max(...Array.from(view.querySelectorAll('.av-picker button, .av-values dd'), part => part.getBoundingClientRect().right)) - edge;
      });
      expect(overflow, `${circuit} at ${width}`).toBeLessThanOrEqual(0.5);
    }
  }
});

test('stepping to the first or last basis state keeps keyboard focus', async ({ page }) => {
  await open(page, '1.2.H0_CX0-1');
  const next = page.getByRole('button', { name: 'Next basis state' });
  const previous = page.getByRole('button', { name: 'Previous basis state' });
  const shown = page.locator('.av-picker strong');
  await expect(previous).toBeDisabled();
  await next.focus();
  for (let press = 0; press < 4; press++) await page.keyboard.press('Enter');
  await expect(shown).toHaveText('|11⟩');
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await previous.focus();
  for (let press = 0; press < 4; press++) await page.keyboard.press('Enter');
  await expect(shown).toHaveText('|00⟩');
  await expect(previous).toBeFocused();
});

test('reduced-motion playback announces the amplitudes once, where it stops', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '1.3.H0_H1_T0_X2', 0);
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('0.5');
  // let the summary for the new position pass before counting.
  await page.waitForTimeout(2000);
  const status = page.locator('.av-view [role="status"]');
  await status.evaluate(node => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    new MutationObserver(() => { if (node.textContent) heard.push(node.textContent); })
      .observe(node, { childList: true, characterData: true, subtree: true });
  });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Step', exact: true })).toHaveValue('4', { timeout: 15000 });
  await expect(status).toContainText('|100⟩, probability 0.2500', { timeout: 5000 });
  expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toHaveLength(1);
});

test('forced colours show the chosen bar height and keep sphere labels in system colours', async ({ page }) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ forcedColors: 'active', colorScheme });
    await open(page, '1.2.H0');
    const look = (name: string) => page.locator('.av-scale label', { hasText: name }).evaluate(label => {
      const { backgroundColor, color } = getComputedStyle(label);
      return { backgroundColor, color };
    });
    const [magnitude, probability] = [await look('Magnitude'), await look('Probability')];
    expect(magnitude.backgroundColor).not.toBe(probability.backgroundColor);
    expect(magnitude.color).not.toBe(probability.color);
    const label = await page.locator('.bs-label').first().evaluate(text => {
      const probe = document.createElement('p');
      probe.style.cssText = 'color: CanvasText; background: Canvas';
      document.body.append(probe);
      const [system, own] = [getComputedStyle(probe), getComputedStyle(text)];
      return { fill: own.fill === system.color, halo: own.stroke === system.backgroundColor };
    });
    expect(label).toEqual({ fill: true, halo: true });
  }
});
