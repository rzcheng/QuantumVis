import { useEffect, useMemo, useReducer, useSyncExternalStore } from 'react';
import { runPrefixes } from '../sim/simulator';
import type { Circuit, QuantumState } from '../types';
import { stateAt, type Transition } from './frames';

export const SPEEDS = [0.5, 1, 2] as const;
export const OPERATION_MS = 700;
// longest time one frame may account for, so a hidden tab resumes where it stopped.
export const MAX_FRAME_MS = 100;

export interface Move {
  readonly from: number;
  readonly to: number;
  // linear in time; easing is applied only when a frame is shown.
  readonly progress: number;
}

export interface PlaybackState {
  readonly circuit: Circuit;
  // the last settled step; equals move.from while a move exists.
  readonly step: number;
  readonly playing: boolean;
  readonly move: Move | null;
  // false when paused part way through an operation.
  readonly running: boolean;
  readonly speed: number;
  readonly reducedMotion: boolean;
}

export type PlaybackAction =
  | { readonly type: 'play' | 'pause' | 'next' | 'previous' }
  | { readonly type: 'seek'; readonly step: number }
  | { readonly type: 'speed'; readonly speed: number }
  | { readonly type: 'motion'; readonly reduced: boolean }
  | { readonly type: 'circuit'; readonly circuit: Circuit }
  | { readonly type: 'tick'; readonly dt: number };

export function initialPlayback(circuit: Circuit, reducedMotion = false): PlaybackState {
  return { circuit, step: 0, playing: false, move: null, running: false, speed: 1, reducedMotion };
}

export function easeInOut(progress: number): number {
  const x = Math.min(1, Math.max(0, progress));
  return x < 0.5 ? 4 * x ** 3 : 1 - 4 * (1 - x) ** 3;
}

function settle(state: PlaybackState, step: number): PlaybackState {
  return { ...state, step, playing: false, move: null, running: false };
}

function start(state: PlaybackState, step: number, direction: 1 | -1, playing: boolean): PlaybackState {
  const to = step + direction;
  if (to < 0 || to > state.circuit.operations.length) return settle(state, step);
  // a single step under reduced motion is a jump; playing keeps the move only as a timer.
  if (state.reducedMotion && !playing) return settle(state, to);
  return { ...state, step, playing, move: { from: step, to, progress: 0 }, running: true };
}

// the easing curve is symmetric, so turning around keeps the visible frame.
function turnAround(state: PlaybackState, move: Move, playing: boolean): PlaybackState {
  return {
    ...state,
    step: move.to,
    playing,
    move: { from: move.to, to: move.from, progress: 1 - move.progress },
    running: true,
  };
}

function manualStep(state: PlaybackState, direction: 1 | -1): PlaybackState {
  const { move, reducedMotion } = state;
  if (move === null) return start(state, state.step, direction, false);
  // under reduced motion the unfinished move was never shown.
  if (reducedMotion) return start(state, move.from, direction, false);
  if (move.to - move.from !== direction) return turnAround(state, move, false);
  if (!state.running) return { ...state, running: true };
  return start(state, move.to, direction, false);
}

function play(state: PlaybackState): PlaybackState {
  const { move, step } = state;
  const last = state.circuit.operations.length;
  if (state.playing || last === 0) return state;
  if (move !== null) {
    return move.to > move.from ? { ...state, playing: true, running: true } : turnAround(state, move, true);
  }
  return start(state, step === last ? 0 : step, 1, true);
}

function tick(state: PlaybackState, dt: number): PlaybackState {
  const { move } = state;
  if (move === null || !state.running || !(dt > 0)) return state;
  const progress = move.progress + (Math.min(dt, MAX_FRAME_MS) * state.speed) / OPERATION_MS;
  if (progress < 1) return { ...state, move: { ...move, progress } };
  if (!state.playing) return settle(state, move.to);
  const next = start(state, move.to, 1, true);
  // carry the remainder so a run of operations keeps an even pace.
  return next.move === null ? next : { ...next, move: { ...next.move, progress: progress - 1 } };
}

function changeMotion(state: PlaybackState, reduced: boolean): PlaybackState {
  const { move } = state;
  if (state.reducedMotion === reduced) return state;
  const next = { ...state, reducedMotion: reduced };
  if (move === null) return next;
  // the hidden timer and a visible tween are not interchangeable, so begin the operation again.
  return state.playing ? { ...next, move: { ...move, progress: 0 } } : settle(next, move.to);
}

// pure: advances playback by one action. `tick` is the only source of time.
export function reducePlayback(state: PlaybackState, action: PlaybackAction): PlaybackState {
  const last = state.circuit.operations.length;
  switch (action.type) {
    case 'play':
      return play(state);
    case 'pause':
      if (!state.playing) return state;
      return state.reducedMotion ? settle(state, state.step) : { ...state, playing: false, running: false };
    case 'next':
      return manualStep(state, 1);
    case 'previous':
      return manualStep(state, -1);
    case 'seek':
      if (Number.isNaN(action.step)) return state;
      return settle(state, Math.min(last, Math.max(0, Math.round(action.step))));
    case 'speed':
      return SPEEDS.some(speed => speed === action.speed) ? { ...state, speed: action.speed } : state;
    case 'motion':
      return changeMotion(state, action.reduced);
    case 'circuit': {
      if (action.circuit === state.circuit) return state;
      const step = Math.min(state.step, action.circuit.operations.length);
      return settle({ ...state, circuit: action.circuit }, step);
    }
    case 'tick':
      return tick(state, action.dt);
  }
}

export function transitionOf(move: Move | null, reducedMotion: boolean): Transition | null {
  if (move === null || reducedMotion) return null;
  return { from: move.from, to: move.to, t: easeInOut(move.progress) };
}

export interface Playback {
  // operations applied at the last settled position; equals transition.from while moving.
  readonly step: number;
  readonly last: number;
  readonly playing: boolean;
  readonly transition: Transition | null;
  readonly state: QuantumState;
  readonly speed: number;
  readonly reducedMotion: boolean;
  play(): void;
  pause(): void;
  next(): void;
  previous(): void;
  seek(step: number): void;
  setSpeed(speed: number): void;
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function subscribeToMotion(onChange: () => void): () => void {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

const prefersReducedMotion = () => window.matchMedia(REDUCED_MOTION).matches;

// `circuit` is compared by identity: pass the same object until it is edited.
export function usePlayback(circuit: Circuit): Playback {
  const reducedMotion = useSyncExternalStore(subscribeToMotion, prefersReducedMotion);
  // queued actions run against the current circuit, so setting a circuit and seeking in the same
  // event clamps to the new length.
  const sync = (state: PlaybackState) => reducePlayback(
    reducePlayback(state, { type: 'circuit', circuit }),
    { type: 'motion', reduced: reducedMotion },
  );
  const [stored, dispatch] = useReducer(
    (state: PlaybackState, action: PlaybackAction) => reducePlayback(sync(state), action),
    circuit,
    initial => initialPlayback(initial, reducedMotion),
  );
  const current = sync(stored);
  // store the synced value now, so undoing back to an earlier circuit cannot revive its playback.
  if (current !== stored) dispatch({ type: 'circuit', circuit });

  const { step, move, playing, running, speed } = current;
  useEffect(() => {
    if (!running) return;
    let previous: number | null = null;
    let request = requestAnimationFrame(function frame(now) {
      if (previous !== null) dispatch({ type: 'tick', dt: now - previous });
      previous = now;
      request = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(request);
  }, [running]);

  const prefixes = useMemo(() => runPrefixes(circuit), [circuit]);
  const transition = useMemo(() => transitionOf(move, reducedMotion), [move, reducedMotion]);
  const state = useMemo(
    () => stateAt(prefixes, circuit, step, transition),
    [prefixes, circuit, step, transition],
  );
  const controls = useMemo(() => ({
    play: () => dispatch({ type: 'play' }),
    pause: () => dispatch({ type: 'pause' }),
    next: () => dispatch({ type: 'next' }),
    previous: () => dispatch({ type: 'previous' }),
    seek: (target: number) => dispatch({ type: 'seek', step: target }),
    setSpeed: (value: number) => dispatch({ type: 'speed', speed: value }),
  }), []);

  return { ...controls, step, last: circuit.operations.length, playing, transition, state, speed, reducedMotion };
}
