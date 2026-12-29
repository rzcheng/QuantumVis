import { useEffect, useId, useRef, useState } from 'react';
import { describeChange } from '../model/changes';
import { affectedByResize, circuitsEqual, setNumQubits } from '../model/circuit';
import { PRESETS } from '../model/presets';
import { MAX_QUBITS } from '../types';
import type { Circuit } from '../types';
import './workspace-toolbar.css';

interface WorkspaceToolbarProps {
  readonly circuit: Circuit;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onClear: () => void;
  readonly onQubits: (n: number) => void;
  readonly onLoad: (circuit: Circuit) => void;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

// stays focusable at a limit, so repeated presses never drop keyboard focus to the page body.
function ActionButton({ label, text, blocked, onPress, className }: {
  label?: string; text: string; blocked: boolean; onPress: () => void; className?: string;
}) {
  return <button type="button" className={className} aria-label={label} aria-disabled={blocked}
    onClick={() => { if (!blocked) onPress(); }}>{text}</button>;
}

function QubitStepper({ value, onQubits }: { value: number; onQubits: (n: number) => void }) {
  return <div className="wt-qubits" role="group" aria-label="Number of qubits">
    <span className="wt-label" aria-hidden="true">Qubits</span>
    <div className="wt-stepper">
      <ActionButton label="Remove a qubit" text="−" blocked={value <= 1} onPress={() => onQubits(value - 1)} />
      <output className="mono" aria-label={count(value, 'qubit')}>{value}</output>
      <ActionButton label="Add a qubit" text="+" blocked={value >= MAX_QUBITS} onPress={() => onQubits(value + 1)} />
    </div>
  </div>;
}

function PresetMenu({ circuit, onLoad }: { circuit: Circuit; onLoad: (circuit: Circuit, name: string) => void }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return <div className="wt-presets"
    onBlur={event => {
      // a null target means a press on something unfocusable, including this panel's own padding.
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (event.key === 'Escape' && open) { event.stopPropagation(); close(); }
    }}>
    <button ref={trigger} type="button" aria-expanded={open} aria-controls={open ? panelId : undefined}
      onClick={() => setOpen(!open)}>
      Presets
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
    </button>
    {open && <>
      <div className="wt-backdrop" onPointerDown={() => setOpen(false)} />
      <ul id={panelId} className="wt-menu" aria-label="Preset circuits">
        {PRESETS.map(preset => <li key={preset.id}>
          <button type="button" aria-current={circuitsEqual(circuit, preset.circuit) ? 'true' : undefined}
            onClick={() => { onLoad(preset.circuit, preset.name); close(); }}>
            <span className="wt-name">{preset.name}</span>
            <span className="wt-size">
              {count(preset.circuit.numQubits, 'qubit')}, {count(preset.circuit.operations.length, 'gate')}
            </span>
            <span className="wt-description">{preset.description}</span>
          </button>
        </li>)}
      </ul>
    </>}
  </div>;
}

interface Travel {
  readonly verb: 'Undid' | 'Redid';
  readonly from: Circuit;
}

// speaks what undo and redo changed; the diagram already shows it to everyone else.
function useTravelMessage(circuit: Circuit) {
  const pending = useRef<Travel | null>(null);
  const [message, setMessage] = useState({ id: 0, text: '' });
  useEffect(() => {
    const travel = pending.current;
    pending.current = null;
    const change = travel === null ? ''
      : travel.verb === 'Undid' ? describeChange(circuit, travel.from) : describeChange(travel.from, circuit);
    // a new id replaces the text node, so repeated words are spoken again.
    setMessage(({ id }) => ({ id: id + 1, text: travel === null || change === '' ? '' : `${travel.verb}: ${change}.` }));
  }, [circuit]);
  return { message, travel: (verb: Travel['verb']) => { pending.current = { verb, from: circuit }; } };
}

export default function WorkspaceToolbar(props: WorkspaceToolbarProps) {
  const { circuit, canUndo, canRedo, onUndo, onRedo, onClear, onQubits, onLoad } = props;
  const [notice, setNotice] = useState<{ readonly text: string; readonly result: Circuit } | null>(null);
  const { message, travel } = useTravelMessage(circuit);
  // dropped for good at the next edit, so a later circuit that happens to match cannot revive it.
  if (notice !== null && !circuitsEqual(notice.result, circuit)) setNotice(null);

  function resize(n: number) {
    const dropped = affectedByResize(circuit, n);
    setNotice(dropped === 0 ? null : {
      text: `Removed ${count(dropped, 'gate')} that used q${n}. Undo restores ${dropped === 1 ? 'it' : 'them'}.`,
      result: setNumQubits(circuit, n),
    });
    onQubits(n);
  }

  function clear() {
    setNotice({
      text: `Cleared ${count(circuit.operations.length, 'gate')}. Undo restores ${circuit.operations.length === 1 ? 'it' : 'them'}.`,
      result: { numQubits: circuit.numQubits, operations: [] },
    });
    onClear();
  }

  function load(next: Circuit, name: string) {
    if (circuitsEqual(circuit, next)) return;
    setNotice({
      text: circuit.operations.length === 0
        ? `Loaded ${name}.`
        : `Loaded ${name}. Undo restores the previous circuit.`,
      result: next,
    });
    onLoad(next);
  }

  return <div className="wt" role="group" aria-label="Circuit controls">
    <PresetMenu circuit={circuit} onLoad={load} />
    <QubitStepper value={circuit.numQubits} onQubits={resize} />
    <div className="wt-history">
      <ActionButton text="Undo" blocked={!canUndo} onPress={() => { travel('Undid'); onUndo(); }} />
      <ActionButton text="Redo" blocked={!canRedo} onPress={() => { travel('Redid'); onRedo(); }} />
      <ActionButton text="Clear" blocked={circuit.operations.length === 0} onPress={clear} />
    </div>
    <p className="wt-notice" role="status">{notice?.text}</p>
    <p className="wt-live" role="status"><span key={message.id}>{message.text}</span></p>
  </div>;
}
