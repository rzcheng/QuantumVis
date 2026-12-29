import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, MouseEvent } from 'react';
import { OPERATION_MS, SPEEDS } from '../playback/usePlayback';
import type { QuantumState } from '../types';
import { ZERO_MAGNITUDE, formatPhase, phaseColor, phaseOf } from './phaseColor';
import './amplitude-view.css';

type Scale = 'magnitude' | 'probability';

const SETTLE_MS = 450;
// longer than one step at the slowest speed: under reduced motion the state holds still between steps.
const ANNOUNCE_MS = 1.25 * OPERATION_MS / Math.min(...SPEEDS);
const HIDE_ZEROS_ABOVE = 16;
const ANNOUNCED_STATES = 4;
const AXIS_TICKS = [1, 0.75, 0.5, 0.25, 0];
const WHEEL_SEGMENTS = 48;

const basisBits = (index: number, qubits: number) => index.toString(2).padStart(qubits, '0');

// display only: a rounded value never shows a negative zero.
function fixed(value: number, digits = 6): string {
  const text = Math.abs(value).toFixed(digits);
  return value < 0 && Number(text) !== 0 ? `−${text}` : text;
}

function formatImaginary(imag: number): string {
  const size = Math.abs(imag).toFixed(6);
  return `${imag < 0 && Number(size) !== 0 ? '−' : '+'} ${size}i`;
}

function describe(state: QuantumState, index: number): string {
  const real = state.real[index];
  const imag = state.imag[index];
  const phase = phaseOf(real, imag);
  return `|${basisBits(index, state.numQubits)}⟩, probability ${(real * real + imag * imag).toFixed(4)}, ${
    phase === null ? 'phase undefined' : `phase ${formatPhase(phase)}`}`;
}

function summarize(state: QuantumState): string {
  const nonZero: number[] = [];
  state.real.forEach((real, index) => {
    if (Math.hypot(real, state.imag[index]) >= ZERO_MAGNITUDE) nonZero.push(index);
  });
  const listed = nonZero.slice(0, ANNOUNCED_STATES).map(index => describe(state, index)).join('; ');
  const rest = nonZero.length - ANNOUNCED_STATES;
  return `${nonZero.length} of ${state.real.length} amplitudes are non-zero. ${listed}${rest > 0 ? `; and ${rest} more` : ''}.`;
}

// follows the state only once it has stopped changing, so assistive text skips animation frames.
function useSettled(state: QuantumState, delay: number): { state: QuantumState; changed: boolean } {
  const [settled, setSettled] = useState({ state, changed: false });
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettled(previous => previous.state === state ? previous : { state, changed: true });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [state, delay]);
  return settled;
}

function PhaseHand({ phase, className }: { phase: number | null; className: string }) {
  if (phase === null) {
    return <svg className={className} viewBox="0 0 36 36" aria-hidden="true"><path className="av-undefined" d="M12 18h12" /></svg>;
  }
  const x = 18 + 14 * Math.cos(phase);
  const y = 18 - 14 * Math.sin(phase);
  return <svg className={className} viewBox="0 0 36 36" aria-hidden="true">
    <circle className="av-ring" cx="18" cy="18" r="15.5" />
    <line className="av-hand" x1="18" y1="18" x2={x} y2={y} stroke={phaseColor(phase)} />
  </svg>;
}

interface ColumnProps {
  id: string;
  index: number;
  bits: string;
  real: number;
  imag: number;
  scale: Scale;
  active: boolean;
  description: string;
}

const Column = memo(function Column({ id, index, bits, real, imag, scale, active, description }: ColumnProps) {
  const phase = phaseOf(real, imag);
  const probability = real * real + imag * imag;
  const height = scale === 'probability' ? probability : Math.sqrt(probability);
  return <div id={id} data-index={index} className={active ? 'av-column av-active' : 'av-column'}
    role="option" aria-selected={active} aria-label={description}>
    <div className="av-plot">
      {phase !== null && <div className="av-bar" style={{ height: `${height * 100}%`, backgroundColor: phaseColor(phase) }} />}
    </div>
    <PhaseHand phase={phase} className="av-phasor" />
    <span className="av-bits">{bits}</span>
  </div>;
});

const Axis = memo(function Axis() {
  return <div className="av-axis" aria-hidden="true">
    {AXIS_TICKS.map(tick => <span key={tick} style={{ bottom: `${tick * 100}%` }}>
      {tick === 0 || tick === 1 ? tick : tick.toFixed(2)}
    </span>)}
  </div>;
});

const WheelRing = memo(function WheelRing() {
  const step = (2 * Math.PI) / WHEEL_SEGMENTS;
  const point = (angle: number) => `${70 + 34 * Math.cos(angle)} ${56 - 34 * Math.sin(angle)}`;
  return <>
    {Array.from({ length: WHEEL_SEGMENTS }, (_, index) => {
      const angle = index * step;
      // a slight overlap hides antialiasing seams.
      return <path key={index} d={`M${point(angle - step * 0.55)}A34 34 0 0 0 ${point(angle + step * 0.55)}`}
        className="av-wheel-arc" stroke={phaseColor(angle)} />;
    })}
    <text x="115" y="60">0</text>
    <text x="70" y="11" textAnchor="middle">π/2</text>
    <text x="25" y="60" textAnchor="end">π</text>
    <text x="70" y="109" textAnchor="middle">−π/2</text>
  </>;
});

function PhaseWheel({ phase }: { phase: number | null }) {
  return <svg className="av-wheel" viewBox="0 0 140 114" role="img"
    aria-label="Phase key. Phase 0 points right and phase increases counterclockwise.">
    <WheelRing />
    {phase === null ? <path className="av-undefined" d="M62 56h16" /> : <>
      <line className="av-wheel-hand" x1="70" y1="56" x2={70 + 27 * Math.cos(phase)} y2={56 - 27 * Math.sin(phase)} />
      <circle className="av-wheel-hub" cx="70" cy="56" r="2.5" />
    </>}
  </svg>;
}

function PickerButton({ label, icon, disabled, onPress }: {
  label: string; icon: string; disabled: boolean; onPress: () => void;
}) {
  // aria-disabled keeps focus here at the first and last state.
  return <button type="button" aria-label={label} aria-disabled={disabled} onClick={() => { if (!disabled) onPress(); }}>
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d={icon} /></svg>
  </button>;
}

function Readout({ state, index, onStep }: {
  state: QuantumState; index: number; onStep: (index: number) => void;
}) {
  const real = state.real[index];
  const imag = state.imag[index];
  const phase = phaseOf(real, imag);
  const probability = real * real + imag * imag;
  return <div className="av-readout">
    <PhaseWheel phase={phase} />
    <div className="av-detail">
      <div className="av-picker">
        <PickerButton label="Previous basis state" icon="M10 3 5 8l5 5" disabled={index === 0} onPress={() => onStep(index - 1)} />
        <strong className="mono">|{basisBits(index, state.numQubits)}⟩</strong>
        <PickerButton label="Next basis state" icon="m6 3 5 5-5 5" disabled={index === state.real.length - 1} onPress={() => onStep(index + 1)} />
      </div>
      <dl className="av-values">
        <div><dt>Amplitude</dt><dd>{fixed(real)} {formatImaginary(imag)}</dd></div>
        <div><dt>Magnitude</dt><dd>{Math.sqrt(probability).toFixed(6)}</dd></div>
        <div><dt>Probability</dt><dd>{probability.toFixed(6)}</dd></div>
        <div><dt>Phase</dt><dd>{phase === null ? <Undefined /> : formatPhase(phase)}</dd></div>
      </dl>
    </div>
  </div>;
}

function Undefined() {
  return <><span aria-hidden="true">–</span><span className="av-sr">undefined</span></>;
}

const Row = memo(function Row({ bits, real, imag }: { bits: string; real: number; imag: number }) {
  const phase = phaseOf(real, imag);
  return <tr>
    <th scope="row">|{bits}⟩</th>
    <td className="av-complex"><span>{fixed(real)}</span> <span>{formatImaginary(imag)}</span></td>
    <td>{(real * real + imag * imag).toFixed(6)}</td>
    <td>{phase === null ? <Undefined /> : <span className="av-phase-cell">
      <i style={{ backgroundColor: phaseColor(phase) }} />{formatPhase(phase)}
    </span>}</td>
  </tr>;
});

function AmplitudeTable({ state, id }: { state: QuantumState; id: string }) {
  const [hideZeros, setHideZeros] = useState(false);
  const count = state.real.length;
  const canHide = count > HIDE_ZEROS_ABOVE;
  const indices = Array.from({ length: count }, (_, index) => index);
  const zeros = indices.filter(index => phaseOf(state.real[index], state.imag[index]) === null);
  const hidden = canHide && hideZeros ? new Set(zeros) : null;
  const total = indices.reduce((sum, index) => sum + state.real[index] ** 2 + state.imag[index] ** 2, 0);
  return <div id={id} className="av-table-panel">
    {canHide && <div className="av-table-tools">
      <label><input type="checkbox" checked={hideZeros} onChange={event => setHideZeros(event.target.checked)} />Hide zero rows</label>
      <span>{hidden ? `${hidden.size} of ${count} rows hidden` : `Showing all ${count} rows, ${zeros.length} zero`}</span>
    </div>}
    <div className={canHide ? 'av-table-scroll av-table-long' : 'av-table-scroll'} tabIndex={0} role="region" aria-label="State vector values">
      <table className="av-table">
        <thead><tr>
          <th scope="col">Basis</th><th scope="col">Amplitude</th><th scope="col">Probability</th><th scope="col">Phase</th>
        </tr></thead>
        <tbody>{indices.map(index => hidden?.has(index) ? null
          : <Row key={index} bits={basisBits(index, state.numQubits)} real={state.real[index]} imag={state.imag[index]} />)}</tbody>
        <tfoot><tr><th scope="row" colSpan={2}>Sum over all {count} states</th><td>{total.toFixed(6)}</td><td /></tr></tfoot>
      </table>
    </div>
    <p className="av-note">Values are rounded to six decimals. A dash means the magnitude is below 10⁻¹², where phase is undefined.</p>
  </div>;
}

function ScaleToggle({ scale, onChange }: { scale: Scale; onChange: (scale: Scale) => void }) {
  const name = useId();
  const options: readonly [Scale, string, string][] = [
    ['magnitude', 'Magnitude', '|a|'], ['probability', 'Probability', '|a|²'],
  ];
  return <fieldset className="av-scale">
    <legend className="av-sr">Bar height</legend>
    <div>{options.map(([value, label, symbol]) => <label key={value} className={scale === value ? 'av-checked' : undefined}>
      <input type="radio" name={name} value={value} checked={scale === value} onChange={() => onChange(value)} />
      {label} <span className="mono">{symbol}</span>
    </label>)}</div>
  </fieldset>;
}

function columnIndex(target: EventTarget): number | null {
  const column = target instanceof Element ? target.closest<HTMLElement>('[data-index]') : null;
  return column ? Number(column.dataset.index) : null;
}

function keyTarget(key: string, active: number, last: number): number | null {
  if (key === 'ArrowRight' || key === 'ArrowDown') return Math.min(last, active + 1);
  if (key === 'ArrowLeft' || key === 'ArrowUp') return Math.max(0, active - 1);
  if (key === 'Home') return 0;
  if (key === 'End') return last;
  return null;
}

export default function AmplitudeView({ state }: { state: QuantumState }) {
  const [scale, setScale] = useState<Scale>('magnitude');
  const [picked, setPicked] = useState(0);
  const [tableOpen, setTableOpen] = useState(false);
  const settled = useSettled(state, SETTLE_MS);
  const rested = useSettled(state, ANNOUNCE_MS);
  const scroller = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const { numQubits, real, imag } = state;
  const count = real.length;
  const active = Math.min(picked, count - 1);
  // right after a resize the settled state still has the old width.
  const described = settled.state.numQubits === numQubits ? settled.state : null;
  const announcement = useMemo(() => rested.changed ? summarize(rested.state) : '', [rested]);

  const pick = (index: number) => {
    setPicked(index);
    const box = scroller.current;
    const column = box?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    if (!box || !column) return;
    // scroll the chart only, never the page.
    const outer = box.getBoundingClientRect();
    const inner = column.getBoundingClientRect();
    if (inner.left < outer.left) box.scrollLeft -= outer.left - inner.left + inner.width;
    else if (inner.right > outer.right) box.scrollLeft += inner.right - outer.right + inner.width;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const next = keyTarget(event.key, active, count - 1);
    if (next === null) return;
    event.preventDefault();
    pick(next);
  };
  const onPoint = (event: PointerEvent | MouseEvent) => {
    const index = columnIndex(event.target);
    if (index !== null) setPicked(index);
  };

  return <section className="av-view" aria-label="State vector amplitudes">
    <div className="av-head">
      <h3>Amplitudes</h3>
      <ScaleToggle scale={scale} onChange={setScale} />
    </div>
    <p className="av-caption">{scale === 'magnitude' ? 'Magnitude |a|' : 'Probability |a|²'} of each basis state, axis 0 to 1</p>
    <div className={`av-chart av-n${count}`} style={{ '--av-count': count } as CSSProperties}>
      <Axis />
      <div className="av-scroll" ref={scroller}>
        <div className="av-columns" role="listbox" tabIndex={0} aria-orientation="horizontal"
          aria-label={`Basis states, ${scale === 'magnitude' ? 'magnitude' : 'probability'} chart`}
          aria-activedescendant={`${baseId}-${active}`} onKeyDown={onKeyDown} onClick={onPoint}
          onPointerMove={event => { if (event.pointerType === 'mouse') onPoint(event); }}>
          {Array.from(real, (value, index) => <Column key={`${numQubits}-${index}`} id={`${baseId}-${index}`} index={index}
            bits={basisBits(index, numQubits)} real={value} imag={imag[index]} scale={scale} active={index === active}
            description={described ? describe(described, index) : `|${basisBits(index, numQubits)}⟩`} />)}
        </div>
      </div>
    </div>
    <p className={`av-order av-order-${count}`}>
      {numQubits === 1 ? 'Labels show q0.' : `Labels run from q${numQubits - 1} to q0.`} Dials show phase, keyed below.
      <span className="av-scroll-hint"> Scroll the chart sideways to see all {count} states.</span>
    </p>
    <Readout state={state} index={active} onStep={pick} />
    <button type="button" className="av-table-toggle" aria-expanded={tableOpen} aria-controls={tableOpen ? `${baseId}-table` : undefined}
      onClick={() => setTableOpen(!tableOpen)}>{tableOpen ? 'Hide table of values' : 'Show table of values'}</button>
    {tableOpen && <AmplitudeTable state={state} id={`${baseId}-table`} />}
    <p className="av-sr" role="status">{announcement}</p>
  </section>;
}
