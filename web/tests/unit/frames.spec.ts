import { expect, test } from '@playwright/test';
import { gateExponent, stateAt, type Transition } from '../../src/playground/playback/frames';
import {
  easeInOut, initialPlayback, MAX_FRAME_MS, OPERATION_MS, reducePlayback, SPEEDS, transitionOf,
  type PlaybackAction, type PlaybackState,
} from '../../src/playground/playback/usePlayback';
import { normSquared, runPrefixes } from '../../src/playground/sim/simulator';
import type { Circuit, GateName, GateOp, QuantumState } from '../../src/playground/types';

const gate = (name: GateName, target: number, control: number | null = null, angle: number | null = null): GateOp =>
  ({ name, target, control, angle });

// every gate, each acting on a state it changes.
const CIRCUIT: Circuit = {
  numQubits: 3,
  operations: [
    gate('RY', 0, null, 0.7), gate('H', 1), gate('X', 2), gate('Y', 0), gate('CX', 2, 1), gate('S', 1),
    gate('T', 0), gate('Z', 1), gate('RX', 2, null, -2.1), gate('RZ', 0, null, 5.3), gate('CZ', 0, 2),
  ],
};
const PREFIXES = runPrefixes(CIRCUIT);
const LAST = CIRCUIT.operations.length;

function distance(a: QuantumState, b: QuantumState): number {
  return Math.max(...a.real.map((value, i) => Math.hypot(value - b.real[i], a.imag[i] - b.imag[i])));
}
const at = (transition: Transition) => stateAt(PREFIXES, CIRCUIT, transition.from, transition);

test.describe('frames', () => {
  test('settled steps are the stored prefixes', () => {
    PREFIXES.forEach((state, step) => expect(stateAt(PREFIXES, CIRCUIT, step, null)).toBe(state));
  });

  test('endpoints are exact in both directions', () => {
    for (let k = 0; k < LAST; k += 1) {
      expect(at({ from: k, to: k + 1, t: 0 })).toBe(PREFIXES[k]);
      expect(at({ from: k, to: k + 1, t: 1 })).toBe(PREFIXES[k + 1]);
      expect(at({ from: k + 1, to: k, t: 0 })).toBe(PREFIXES[k + 1]);
      expect(at({ from: k + 1, to: k, t: 1 })).toBe(PREFIXES[k]);
    }
  });

  test('going back retraces the forward path', () => {
    for (let k = 0; k < LAST; k += 1) {
      for (const t of [0.01, 0.25, 0.5, 0.8, 0.99]) {
        expect(distance(at({ from: k, to: k + 1, t }), at({ from: k + 1, to: k, t: 1 - t }))).toBeLessThan(1e-14);
      }
    }
  });

  test('path is continuous, normalized, and meets both endpoints', () => {
    const count = 400;
    for (let k = 0; k < LAST; k += 1) {
      for (const [from, to] of [[k, k + 1], [k + 1, k]]) {
        let previous = at({ from, to, t: 0 });
        let largestStep = 0;
        let largestDrift = 0;
        for (let i = 1; i <= count; i += 1) {
          const state = at({ from, to, t: i / count });
          largestStep = Math.max(largestStep, distance(previous, state));
          largestDrift = Math.max(largestDrift, Math.abs(normSquared(state) - 1));
          previous = state;
        }
        // no gate in this circuit turns an amplitude faster than π per unit of t.
        expect(largestStep).toBeLessThan((Math.PI / count) * 1.01);
        expect(largestDrift).toBeLessThan(1e-12);
      }
    }
  });

  test('in-between frames differ from both endpoints', () => {
    for (let k = 0; k < LAST; k += 1) {
      const middle = at({ from: k, to: k + 1, t: 0.5 });
      expect(distance(middle, PREFIXES[k])).toBeGreaterThan(0.05);
      expect(distance(middle, PREFIXES[k + 1])).toBeGreaterThan(0.05);
    }
  });

  test('half of X from |0⟩ is an equal superposition', () => {
    const circuit: Circuit = { numQubits: 1, operations: [gate('X', 0)] };
    const middle = stateAt(runPrefixes(circuit), circuit, 0, { from: 0, to: 1, t: 0.5 });
    // sqrt(X)|0⟩ = ((1+i)/2, (1-i)/2)
    expect(distance(middle, {
      numQubits: 1, real: Float64Array.of(0.5, 0.5), imag: Float64Array.of(0.5, -0.5),
    })).toBeLessThan(1e-12);
  });

  test('exponent rises forward and falls backward', () => {
    expect(gateExponent({ from: 2, to: 3, t: 0.25 })).toBe(0.25);
    expect(gateExponent({ from: 3, to: 2, t: 0.25 })).toBe(0.75);
  });

  test('stored prefixes are not changed', () => {
    const before = PREFIXES.map(state => ({ ...state, real: state.real.slice(), imag: state.imag.slice() }));
    for (let k = 0; k < LAST; k += 1) at({ from: k, to: k + 1, t: 0.4 });
    expect(PREFIXES).toEqual(before);
  });

  test('rejects positions outside the circuit', () => {
    for (const step of [-1, LAST + 1, 0.5, NaN]) {
      expect(() => stateAt(PREFIXES, CIRCUIT, step, null)).toThrow(RangeError);
    }
    for (const [from, to, t] of [[0, 2, 0.5], [1, 1, 0.5], [LAST, LAST + 1, 0.5], [0, -1, 0], [0, 1, NaN]]) {
      expect(() => at({ from, to, t })).toThrow(RangeError);
    }
    expect(() => stateAt(PREFIXES.slice(1), CIRCUIT, 0, null)).toThrow(RangeError);
  });
});

test.describe('playback reducer', () => {
  const FRAME = 20;
  const three: Circuit = { numQubits: 2, operations: CIRCUIT.operations.slice(0, 1).concat(gate('H', 1), gate('CX', 0, 1)) };
  const empty: Circuit = { numQubits: 2, operations: [] };
  const send = (state: PlaybackState, ...actions: (PlaybackAction | 'play' | 'pause' | 'next' | 'previous')[]) =>
    actions.reduce<PlaybackState>((s, a) => reducePlayback(s, typeof a === 'string' ? { type: a } : a), state);
  const wait = (state: PlaybackState, ms: number) =>
    send(state, ...Array.from({ length: ms / FRAME }, () => ({ type: 'tick', dt: FRAME }) as const));
  const seek = (step: number) => ({ type: 'seek', step }) as const;
  const at0 = initialPlayback(three);
  const shown = (state: PlaybackState) => transitionOf(state.move, state.reducedMotion);
  // the visible coordinate along the circuit.
  const position = (state: PlaybackState) => {
    const t = shown(state);
    return t ? t.from + (t.to - t.from) * t.t : state.step;
  };

  test('easing is exact at the ends, monotonic and symmetric', () => {
    expect([easeInOut(0), easeInOut(0.5), easeInOut(1)]).toEqual([0, 0.5, 1]);
    for (let i = 1; i <= 100; i += 1) {
      expect(easeInOut(i / 100)).toBeGreaterThan(easeInOut((i - 1) / 100));
      expect(easeInOut(i / 100) + easeInOut(1 - i / 100)).toBeCloseTo(1, 14);
    }
  });

  test('one operation takes the documented time at each speed', () => {
    for (const speed of SPEEDS) {
      let state = send(at0, { type: 'speed', speed }, 'next');
      let elapsed = 0;
      while (state.move) { state = send(state, { type: 'tick', dt: 1 }); elapsed += 1; }
      expect(Math.abs(elapsed - OPERATION_MS / speed)).toBeLessThanOrEqual(1);
      expect(state).toMatchObject({ step: 1, playing: false, running: false });
    }
  });

  test('play runs every operation at an even pace, then stops', () => {
    let state = send(at0, 'play');
    expect(state).toMatchObject({ playing: true, step: 0 });
    state = wait(state, OPERATION_MS + FRAME);
    expect(state.step).toBe(1);
    expect(state.move!.progress).toBeCloseTo(FRAME / OPERATION_MS, 12);
    state = wait(state, 2 * OPERATION_MS);
    expect(state).toMatchObject({ step: 3, playing: false, running: false, move: null });
  });

  test('play at the end restarts from the initial state', () => {
    const state = send(at0, seek(3), 'play');
    expect(state).toMatchObject({ step: 0, playing: true, move: { from: 0, to: 1, progress: 0 } });
  });

  test('pause freezes the frame and play continues from it', () => {
    const playing = wait(send(at0, 'play'), 300);
    const paused = wait(send(playing, 'pause'), 1000);
    expect(paused).toMatchObject({ playing: false, running: false });
    expect(position(paused)).toBe(position(playing));
    expect(send(paused, 'play')).toEqual(playing);
    expect(wait(send(paused, 'next'), OPERATION_MS)).toMatchObject({ step: 1, move: null });
    expect(wait(send(paused, 'previous'), OPERATION_MS)).toMatchObject({ step: 0, move: null });
  });

  test('rapid next finishes the current operation and starts the next', () => {
    const state = send(wait(send(at0, 'next'), 200), 'next');
    expect(state).toMatchObject({ step: 1, move: { from: 1, to: 2, progress: 0 }, running: true });
    expect(wait(send(state, 'next'), OPERATION_MS)).toMatchObject({ step: 3, move: null });
    expect(send(state, 'next', 'next', 'next')).toMatchObject({ step: 3, move: null, running: false });
  });

  test('rapid previous mirrors next', () => {
    const state = send(wait(send(at0, seek(3), 'previous'), 200), 'previous');
    expect(state).toMatchObject({ step: 2, move: { from: 2, to: 1, progress: 0 } });
    expect(send(state, 'previous', 'previous')).toMatchObject({ step: 0, move: null });
  });

  test('reversing part way keeps the visible frame', () => {
    const forward = wait(send(at0, seek(1), 'next'), 260);
    const back = send(forward, 'previous');
    expect(position(back)).toBeCloseTo(position(forward), 12);
    expect(wait(back, OPERATION_MS)).toMatchObject({ step: 1, move: null });
    const play = send(back, 'play');
    expect(position(play)).toBeCloseTo(position(forward), 12);
    expect(play).toMatchObject({ playing: true, move: { from: 1, to: 2 } });
  });

  test('next while playing advances once more and stops', () => {
    const state = send(wait(send(at0, 'play'), 200), 'next');
    expect(state).toMatchObject({ step: 1, playing: false, move: { from: 1, to: 2 } });
    expect(wait(state, 2 * OPERATION_MS)).toMatchObject({ step: 2, move: null });
  });

  test('stepping past either end does nothing', () => {
    expect(send(at0, 'previous')).toEqual(at0);
    expect(send(at0, seek(3), 'next')).toEqual(send(at0, seek(3)));
  });

  test('a long gap between frames counts as one short frame', () => {
    const playing = wait(send(at0, 'play'), 100);
    const later = send(playing, { type: 'tick', dt: 3_600_000 });
    expect(later).toEqual(send(playing, { type: 'tick', dt: MAX_FRAME_MS }));
    expect(send(playing, { type: 'tick', dt: -5 }, { type: 'tick', dt: NaN })).toBe(playing);
  });

  test('changing speed keeps the visible frame', () => {
    const playing = wait(send(at0, 'play'), 300);
    const faster = send(playing, { type: 'speed', speed: 2 });
    expect(position(faster)).toBe(position(playing));
    for (const speed of [0, -1, 3, NaN, Infinity]) expect(send(playing, { type: 'speed', speed })).toBe(playing);
  });

  test('seek is immediate, clamped, and stops playback', () => {
    const playing = wait(send(at0, 'play'), 300);
    expect(send(playing, seek(2))).toMatchObject({ step: 2, playing: false, move: null, running: false });
    expect(send(playing, seek(99)).step).toBe(3);
    expect(send(playing, seek(-4)).step).toBe(0);
    expect(send(playing, seek(NaN))).toBe(playing);
  });

  test('a new circuit clamps the cursor and pauses; the same one is ignored', () => {
    const playing = wait(send(at0, seek(2), 'play'), 300);
    expect(send(playing, { type: 'circuit', circuit: three })).toBe(playing);
    const shorter = { ...three, operations: three.operations.slice(0, 1) };
    expect(send(playing, { type: 'circuit', circuit: shorter }))
      .toMatchObject({ circuit: shorter, step: 1, playing: false, move: null, running: false });
    expect(send(playing, { type: 'circuit', circuit: { ...three } })).toMatchObject({ step: 2, playing: false, move: null });
  });

  test('an empty circuit cannot play', () => {
    const state = initialPlayback(empty);
    expect(send(state, 'play')).toEqual(state);
    expect(send(state, 'next', 'previous', seek(1))).toEqual(state);
  });

  test('reduced motion jumps and never shows a transition', () => {
    const reduced = initialPlayback(three, true);
    expect(send(reduced, 'next', 'next')).toMatchObject({ step: 2, move: null });
    expect(send(reduced, seek(2), 'previous')).toMatchObject({ step: 1, move: null });
    let state = send(reduced, 'play');
    const steps = [state.step];
    while (state.playing) {
      state = wait(state, FRAME);
      expect(shown(state)).toBeNull();
      if (state.step !== steps[steps.length - 1]) steps.push(state.step);
    }
    expect(steps).toEqual([0, 1, 2, 3]);
    const partway = wait(send(reduced, 'play'), 300);
    expect(send(partway, 'pause')).toMatchObject({ step: 0, move: null });
    expect(send(partway, 'next')).toMatchObject({ step: 1, playing: false, move: null });
  });

  test('turning reduced motion on finishes a manual step', () => {
    const state = send(wait(send(at0, 'next'), 200), { type: 'motion', reduced: true });
    expect(state).toMatchObject({ step: 1, move: null, running: false });
  });

  test('invariants hold for long random input', () => {
    // fixed-seed park-miller generator.
    let seed = 20260914;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const shorter = { ...CIRCUIT, operations: CIRCUIT.operations.slice(0, 4) };
    const choices: (() => PlaybackAction)[] = [
      () => ({ type: 'play' }), () => ({ type: 'pause' }), () => ({ type: 'next' }), () => ({ type: 'previous' }),
      () => seek(Math.floor(random() * 14) - 1), () => ({ type: 'speed', speed: SPEEDS[Math.floor(random() * 3)] }),
      () => ({ type: 'motion', reduced: random() < 0.3 }),
      () => ({ type: 'circuit', circuit: random() < 0.5 ? CIRCUIT : shorter }),
    ];
    const prefixes = new Map([[CIRCUIT, PREFIXES], [shorter, runPrefixes(shorter)]]);
    let state = initialPlayback(CIRCUIT);
    for (let i = 0; i < 20_000; i += 1) {
      const action: PlaybackAction = random() < 0.7
        ? { type: 'tick', dt: random() * 120 } : choices[Math.floor(random() * choices.length)]();
      const before = position(state);
      const wasReduced = state.reducedMotion;
      state = reducePlayback(state, action);
      const last = state.circuit.operations.length;
      const { move, step } = state;
      const frame = stateAt(prefixes.get(state.circuit)!, state.circuit, step, shown(state));
      const checks = {
        'step in range': step >= 0 && step <= last,
        'playing implies running': !state.playing || state.running,
        'running implies a move': !state.running || move !== null,
        'move is one operation from step': move === null
          || (move.from === step && Math.abs(move.to - step) === 1 && move.to >= 0 && move.to <= last),
        'progress in range': move === null || (move.progress >= 0 && move.progress <= 1),
        // 200 ms of steady motion at most, scaled by the peak easing slope of 3.
        'ticks do not jump': action.type !== 'tick' || wasReduced
          || Math.abs(position(state) - before) <= (3 * 2 * MAX_FRAME_MS) / OPERATION_MS,
        'state is normalized': Math.abs(normSquared(frame) - 1) < 1e-12,
      };
      // one assertion only on failure keeps this loop short.
      const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
      if (failed.length > 0) expect(failed, `action ${i}: ${JSON.stringify(action)}`).toEqual([]);
    }
  });
});
