import { useId, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, ReactNode } from 'react';
import { decimalAngle, formatAngle, formatDegrees, gateLabel, isRotation, parseAngle } from '../model/circuit';
import { matrixOf } from '../sim/simulator';
import type { Circuit, GateName, GateOp } from '../types';
import './gate-inspector.css';

interface GateInspectorProps {
  readonly circuit: Circuit;
  readonly selected: number | null;
  readonly onChange: (index: number, op: GateOp, coalesceKey?: string) => void;
  readonly onRemove: (index: number) => void;
  readonly onDeselect: () => void;
}

type Edit = (op: GateOp, coalesceKey?: string) => void;

const DESCRIPTIONS: Readonly<Record<GateName, string>> = {
  X: 'Exchanges the |0⟩ and |1⟩ amplitudes. On the Bloch sphere, a half turn about x.',
  Y: 'Exchanges the |0⟩ and |1⟩ amplitudes with phases ±i. On the Bloch sphere, a half turn about y.',
  Z: 'Flips the sign of the |1⟩ amplitude. On the Bloch sphere, a half turn about z.',
  H: 'Takes |0⟩ and |1⟩ to equal superpositions with opposite relative sign.',
  S: 'Multiplies the |1⟩ amplitude by i. On the Bloch sphere, a quarter turn about z.',
  T: 'Advances the phase of the |1⟩ amplitude by π/4. On the Bloch sphere, an eighth turn about z.',
  RX: 'Rotates by θ about the x axis of the Bloch sphere. The matrix uses the half angle θ/2.',
  RY: 'Rotates by θ about the y axis of the Bloch sphere. The matrix uses the half angle θ/2.',
  RZ: 'Rotates by θ about the z axis of the Bloch sphere. The matrix uses the half angle θ/2.',
  CX: 'Applies X to the target wherever the control is 1.',
  CZ: 'Flips the sign wherever both qubits are 1. The gate is symmetric, so swapping its qubits gives the same operation.',
};

const COMMON_ANGLES = [-Math.PI / 2, -Math.PI / 4, 0, Math.PI / 4, Math.PI / 2, Math.PI];

// slider positions are whole multiples of π/48, which include every multiple of π/16 and π/12.
const TICKS_PER_PI = 48;
const MAX_TICK = 2 * TICKS_PER_PI;

function tickAngle(tick: number): number {
  let a = Math.abs(tick);
  let b = TICKS_PER_PI;
  while (b !== 0) [a, b] = [b, a % b];
  // reducing first gives the same float as typing the angle, e.g. exactly Math.PI / 4.
  return ((tick / a) * Math.PI) / (TICKS_PER_PI / a) + 0;
}

function nearestTick(angle: number): number {
  const tick = Math.round((angle * TICKS_PER_PI) / Math.PI);
  return Math.min(MAX_TICK, Math.max(-MAX_TICK, tick));
}

// unique across selections, so two drags of the same gate never merge into one undo entry.
let gestures = 0;

const near = (a: number, b: number) => Math.abs(a - b) < 1e-12;

function realText(value: number): string {
  const magnitude = Math.abs(value);
  const sign = value < 0 ? '−' : '';
  if (near(magnitude, 0)) return '0';
  if (near(magnitude, 1)) return `${sign}1`;
  if (near(magnitude, Math.SQRT1_2)) return `${sign}1/√2`;
  const digits = magnitude.toFixed(4);
  return Number(digits) === 0 ? '≈0' : `${sign}${digits}`;
}

function MatrixEntry({ re, im }: { re: number; im: number }) {
  if (near(im, 0)) return realText(re);
  if (near(re, 0)) {
    const text = realText(im);
    if (text.endsWith('/√2')) return `${text.replace('1/', 'i/')}`;
    return text === '≈0' ? text : `${text.replace(/1$/, near(Math.abs(im), 1) ? '' : '1')}i`;
  }
  // the only entries with both parts are pure phases, from T and RZ.
  const phase = formatAngle(Math.atan2(im, re));
  const exponent = phase.startsWith('−') ? `−i${phase.slice(1)}` : `i${phase}`;
  return <><span aria-hidden="true">e<sup>{exponent}</sup></span>
    <span className="gi-hidden">e to the power {exponent}</span></>;
}

function Matrix({ op, caption }: { op: GateOp; caption: string }) {
  const [re00, im00, re01, im01, re10, im10, re11, im11] = matrixOf(op);
  return <table className="gi-matrix mono">
    <caption>{caption}</caption>
    <thead><tr>
      <td />
      <th scope="col">|0⟩</th><th scope="col">|1⟩</th>
    </tr></thead>
    <tbody>
      <tr><th scope="row">|0⟩</th>
        <td><MatrixEntry re={re00} im={im00} /></td><td><MatrixEntry re={re01} im={im01} /></td></tr>
      <tr><th scope="row">|1⟩</th>
        <td><MatrixEntry re={re10} im={im10} /></td><td><MatrixEntry re={re11} im={im11} /></td></tr>
    </tbody>
  </table>;
}

function GateAction({ op }: { op: GateOp }) {
  const applied = op.name === 'CX' ? 'X' : 'Z';
  return <div className="gi-action">
    <p>{DESCRIPTIONS[op.name]}</p>
    {op.control === null
      ? <Matrix op={op} caption="Matrix, input in columns" />
      : <>
        <dl className="gi-cases">
          <dt className="mono">q{op.control} = 0</dt><dd>q{op.target} unchanged</dd>
          <dt className="mono">q{op.control} = 1</dt><dd>{applied} acts on q{op.target}</dd>
        </dl>
        <Matrix op={{ name: applied, target: op.target, control: null, angle: null }}
          caption={`Matrix on q${op.target} when q${op.control} = 1`} />
      </>}
  </div>;
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="gi-field"><label htmlFor={id}>{label}</label>{children(id)}</div>;
}

function QubitFields({ op, numQubits, onEdit }: { op: GateOp; numQubits: number; onEdit: Edit }) {
  const qubits = Array.from({ length: numQubits }, (_, qubit) => qubit);
  const { control, target } = op;
  const swapped: GateOp = control === null ? op : { ...op, control: target, target: control };
  return <div className={control === null ? 'gi-qubits' : 'gi-qubits gi-pair'}>
    {control !== null && <>
      <Field label="Control">{id => <select id={id} value={control}
        onChange={event => onEdit({ ...op, control: Number(event.target.value) })}>
        {qubits.filter(qubit => qubit !== target).map(qubit => <option key={qubit} value={qubit}>q{qubit}</option>)}
      </select>}</Field>
      <button type="button" className="gi-swap" onClick={() => onEdit(swapped)}
        aria-label={`Swap control q${control} and target q${target}`}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7h13M12.5 3.5 16 7M17 13H4M7.5 16.5 4 13" /></svg>
        <span>Swap</span>
      </button>
    </>}
    <Field label="Target">{id => <select id={id} value={target} onChange={event => {
      const next = Number(event.target.value);
      // moving the target onto the control exchanges the two roles.
      onEdit(next === control ? swapped : { ...op, target: next });
    }}>
      {qubits.map(qubit => <option key={qubit} value={qubit}>
        q{qubit}{qubit === control ? ' (swap)' : ''}
      </option>)}
    </select>}</Field>
  </div>;
}

function AngleText({ angle, onCommit }: { angle: number; onCommit: (angle: number) => void }) {
  const id = useId();
  // null while the field mirrors the gate; typed text is kept until it parses.
  const [draft, setDraft] = useState<{ readonly text: string; readonly from: number } | null>(null);
  const [invalid, setInvalid] = useState(false);
  // an edit made elsewhere (slider, undo) replaces unfinished text.
  const active = draft !== null && draft.from === angle ? draft : null;
  const degrees = formatDegrees(angle);
  const showError = active !== null && invalid;

  function reset() {
    setDraft(null);
    setInvalid(false);
  }

  function commit() {
    if (active === null) return;
    // unchanged rounded text must not overwrite the full-precision angle.
    if (active.text.trim() === formatAngle(angle)) return reset();
    const parsed = parseAngle(active.text);
    if (parsed === null) return setInvalid(true);
    reset();
    onCommit(parsed);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    commit();
  }

  return <form className="gi-angle-text" onSubmit={submit} noValidate>
    <label htmlFor={id}>Angle θ</label>
    <input id={id} type="text" className="mono" value={active?.text ?? formatAngle(angle)}
      autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={64}
      aria-invalid={showError} aria-describedby={`${id}-note`}
      onChange={event => { setDraft({ text: event.target.value, from: angle }); setInvalid(false); }}
      onBlur={commit}
      onKeyDown={event => {
        if (event.key !== 'Escape' || active === null) return;
        // the first Escape only reverts the text.
        event.stopPropagation();
        reset();
      }} />
    <p id={`${id}-note`} className={showError ? 'gi-note gi-error' : 'gi-note'}>
      {showError
        ? <span role="alert">Not a valid angle. Try π/2, -3pi/4 or 0.25. The gate still uses {formatAngle(angle)}.</span>
        : <span className="gi-readout mono"><span>{decimalAngle(angle)} rad</span> {degrees !== null && <span>{degrees}</span>}</span>}
    </p>
  </form>;
}

function AngleFields({ op, index, onEdit }: { op: GateOp & { readonly angle: number }; index: number; onEdit: Edit }) {
  // a press starts one undo entry; arrow keys share one until the slider loses focus.
  const gesture = useRef(0);
  const beginGesture = () => { gestures += 1; gesture.current = gestures; };
  const position = (nearestTick(op.angle) + MAX_TICK) / (2 * MAX_TICK);
  // the filled part of the track runs from zero to the angle, in either direction.
  const fill = { '--gi-from': Math.min(position, 0.5), '--gi-to': Math.max(position, 0.5) } as CSSProperties;
  const outside = Math.abs(op.angle) > 2 * Math.PI + 1e-12;
  return <div className="gi-angle">
    <AngleText angle={op.angle} onCommit={angle => onEdit({ ...op, angle })} />
    <div className="gi-slider">
      <input type="range" aria-label="Angle slider" min={-MAX_TICK} max={MAX_TICK} step="1"
        value={nearestTick(op.angle)} style={fill}
        aria-valuetext={`${formatAngle(op.angle)} radians`}
        onPointerDown={beginGesture} onBlur={() => { gesture.current = 0; }}
        onChange={event => {
          if (gesture.current === 0) beginGesture();
          onEdit({ ...op, angle: tickAngle(Number(event.target.value)) }, `angle-${index}-${gesture.current}`);
        }} />
      <div className="gi-scale mono" aria-hidden="true">
        <span>−2π</span><span>−π</span><span>0</span><span>π</span><span>2π</span>
      </div>
      {outside && <p className="gi-note">This angle is beyond the slider, which covers −2π to 2π.</p>}
    </div>
    <div className="gi-common" role="group" aria-label="Common angles">
      {COMMON_ANGLES.map(angle => <button key={angle} type="button" className="mono"
        aria-pressed={near(angle, op.angle)} onClick={() => onEdit({ ...op, angle })}>
        {formatAngle(angle)}
      </button>)}
    </div>
  </div>;
}

export default function GateInspector({ circuit, selected, onChange, onRemove, onDeselect }: GateInspectorProps) {
  const headingId = useId();
  const section = useRef<HTMLElement>(null);
  const op = selected === null ? undefined : circuit.operations[selected];

  // the pressed button unmounts, so keyboard focus moves to the panel instead of the page body.
  function leave(action: () => void) {
    action();
    section.current?.focus({ preventScroll: true });
  }

  if (selected === null || op === undefined) {
    return <section ref={section} tabIndex={-1} className="gi gi-empty surface" aria-labelledby={headingId}>
      <h3 id={headingId}>Gate details</h3>
      <p>{circuit.operations.length === 0
        ? 'Add a gate to the circuit to see its matrix and settings here.'
        : 'Select a gate in the circuit to change its qubits or angle.'}</p>
    </section>;
  }

  const edit: Edit = (next, coalesceKey) => onChange(selected, next, coalesceKey);
  return <section ref={section} tabIndex={-1} className="gi surface" aria-labelledby={headingId}>
    <div className="gi-header">
      <div>
        <p className="gi-step">Gate {selected + 1} of {circuit.operations.length}</p>
        <h3 id={headingId} className="mono">{gateLabel(op)}</h3>
      </div>
      <div className="gi-buttons">
        <button type="button" onClick={() => leave(() => onRemove(selected))}>Remove</button>
        <button type="button" onClick={() => leave(onDeselect)}>Done</button>
      </div>
    </div>
    <div className="gi-body">
      {/* a new gate starts with fresh text, never another gate's draft */}
      <div className="gi-fields" key={`${selected}-${op.name}`}>
        <QubitFields op={op} numQubits={circuit.numQubits} onEdit={edit} />
        {isRotation(op.name) && op.angle !== null &&
          <AngleFields op={{ ...op, angle: op.angle }} index={selected} onEdit={edit} />}
      </div>
      <GateAction op={op} />
    </div>
  </section>;
}
