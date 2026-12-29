import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { gateLabel } from '../model/circuit';
import { gateExponent } from '../playback/frames';
import { SPEEDS, type Playback } from '../playback/usePlayback';
import type { Circuit } from '../types';
import './playback-controls.css';

const ICONS = {
  start: 'M4.5 4v12M15.5 4.5 7.5 10l8 5.5z',
  previous: 'M14 4.5 6 10l8 5.5z',
  play: 'M6 4 16 10 6 16z',
  pause: 'M7 4.5v11M13 4.5v11',
  next: 'M6 4.5 14 10l-8 5.5z',
  end: 'M15.5 4v12M4.5 4.5l8 5.5-8 5.5z',
} as const;

// at most this many intervals are marked; longer circuits mark every 2nd, 4th or 8th step.
const MAX_MARKS = 16;

function markedSteps(last: number): number[] {
  if (last === 0) return [0];
  let stride = 1;
  while (last / stride > MAX_MARKS) stride *= 2;
  // the end is always marked; a mark crowding it is left out.
  const steps = Array.from({ length: Math.round(last / stride) }, (_, index) => index * stride);
  return [...steps, last];
}

// the operation shown is the one being applied or undone, otherwise the last one applied.
function describe(playback: Playback, circuit: Circuit): { count: string; detail: string } {
  const { step, last, transition } = playback;
  const shown = transition ? Math.max(transition.from, transition.to) : step;
  if (last === 0) return { count: 'Step 0 of 0', detail: 'no operations yet' };
  const detail = shown === 0 ? `initial state |${'0'.repeat(circuit.numQubits)}⟩` : gateLabel(circuit.operations[shown - 1]);
  return { count: `Step ${shown} of ${last}`, detail };
}

function TransportButton({ icon, label, disabled, primary = false, onPress }: {
  icon: keyof typeof ICONS; label: string; disabled: boolean; primary?: boolean; onPress: () => void;
}) {
  // aria-disabled keeps focus here when stepping reaches an end.
  return <button type="button" className={`pc-button${primary ? ' pc-primary' : ''}`} aria-label={label}
    title={label} aria-disabled={disabled} onClick={() => { if (!disabled) onPress(); }}>
    <svg className="pc-icon" viewBox="0 0 20 20" aria-hidden="true"><path d={ICONS[icon]} /></svg>
  </button>;
}

function Scrubber({ playback, valueText }: { playback: Playback; valueText: string }) {
  const { step, last, playing, transition, seek } = playback;
  const position = transition ? transition.from + (transition.to - transition.from) * transition.t : step;
  const style: CSSProperties & Record<'--pc-position', number> = { '--pc-position': last === 0 ? 0 : position / last };
  return <div className="pc-scrubber" style={style}>
    <input type="range" min={0} max={last} step={1} value={step} disabled={last === 0}
      aria-label="Step" aria-valuetext={valueText}
      onPointerDown={() => { if (playing || transition) seek(step); }}
      onChange={event => seek(Number(event.currentTarget.value))} />
    <div className="pc-rail" aria-hidden="true">
      {markedSteps(last).map(mark => <span key={mark} className={`pc-mark${mark <= position ? ' pc-passed' : ''}`}
        style={{ left: last === 0 ? 0 : `${(mark / last) * 100}%` }} />)}
      <span className="pc-fill" />
      <span className="pc-thumb" />
    </div>
  </div>;
}

export function FrameNote({ reducedMotion }: { reducedMotion: boolean }): ReactNode {
  if (reducedMotion) return <>Reduced motion is on: playback moves from step to step with no frames in between.</>;
  return <>Between steps: fractional gates <span className="pc-power">U<sup>t</sup></span>, not covered by the CPU
    check.</>;
}

export default function PlaybackControls({ playback, circuit, note = true }: {
  playback: Playback; circuit: Circuit;
  // off where this bar stays pinned over a small screen; the page then shows the note elsewhere.
  note?: boolean;
}) {
  const { step, last, playing, transition, speed, reducedMotion } = playback;
  const noteId = useId();
  const { count, detail } = describe(playback, circuit);
  const status = `${count}, ${detail}`;
  const moving = playing || transition !== null;
  const canGoBack = step > 0 || transition !== null;
  const canGoForward = step < last || transition !== null;

  // announce once, where a command from here comes to rest; edits and scrubbing stay quiet.
  const [announcement, setAnnouncement] = useState('');
  const awaiting = useRef(false);
  // what was announced can stop being true, as when an edit takes the step away.
  if (announcement !== '' && announcement !== status) setAnnouncement('');
  useEffect(() => { awaiting.current = false; }, [circuit]);
  useEffect(() => {
    if (moving || !awaiting.current) return;
    awaiting.current = false;
    setAnnouncement(status);
  }, [moving, status]);
  const command = (run: () => void) => () => {
    awaiting.current = true;
    setAnnouncement('');
    run();
  };
  const toStart = command(() => playback.seek(0));
  const toEnd = command(() => playback.seek(last));
  const previous = command(playback.previous);
  const next = command(playback.next);
  const toggle = command(playing ? playback.pause : playback.play);

  // bubbles only from controls in this region. native keys on the slider, select and buttons win.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (last === 0 || !(event.target instanceof Element)) return;
    const control = event.target.closest('button, input, select')?.tagName;
    if (control === 'SELECT') return;
    if (event.key === ' ') {
      if (control === 'BUTTON') return;
      event.preventDefault();
      if (!event.repeat) toggle();
      return;
    }
    if (control === 'INPUT') return;
    const run = { ArrowLeft: previous, ArrowRight: next, Home: toStart, End: toEnd }[event.key];
    if (!run) return;
    event.preventDefault();
    run();
  };

  return <section className="pc" aria-label="Playback" aria-describedby={note ? noteId : undefined} tabIndex={-1} onKeyDown={onKeyDown}>
    <div className="pc-layout">
      <p className="pc-status">
        <span className="pc-count">{count}</span>
        <span className="pc-separator"> · </span>
        <span className="pc-detail">{detail}</span>
        {transition && <span className="pc-exponent" aria-hidden="true">t = {gateExponent(transition).toFixed(2)}</span>}
      </p>
      <p className="pc-live" role="status">{announcement}</p>
      <div className="pc-controls">
        <div className="pc-transport">
          <TransportButton icon="start" label="To start" disabled={!canGoBack} onPress={toStart} />
          <TransportButton icon="previous" label="Previous step" disabled={!canGoBack} onPress={previous} />
          <TransportButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Play'} primary
            disabled={last === 0} onPress={toggle} />
          <TransportButton icon="next" label="Next step" disabled={!canGoForward} onPress={next} />
          <TransportButton icon="end" label="To end" disabled={!canGoForward} onPress={toEnd} />
        </div>
        <Scrubber playback={playback} valueText={status} />
        <label className="pc-speed">
          <span>Speed</span>
          <select value={speed} onChange={event => playback.setSpeed(Number(event.currentTarget.value))}>
            {SPEEDS.map(value => <option key={value} value={value}>{value}×</option>)}
          </select>
        </label>
      </div>
      {note && <p className="pc-note" id={noteId}><FrameNote reducedMotion={reducedMotion} /></p>}
    </div>
  </section>;
}
