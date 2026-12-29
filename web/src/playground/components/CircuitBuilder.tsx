import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import { createGate, gateLabel, isControlled } from '../model/circuit';
import type { Transition } from '../playback/frames';
import { MAX_OPERATIONS } from '../types';
import type { Circuit, GateName, GateOp } from '../types';
import { BoardGate } from './builder/BoardGate';
import { DragGhost } from './builder/DragGhost';
import { GatePalette } from './builder/GatePalette';
import { Placeholder } from './builder/Placeholder';
import { PlacementSlots } from './builder/PlacementSlots';
import { Playhead } from './builder/Playhead';
import { StepMarkers } from './builder/StepMarkers';
import { GATE_INFO } from './builder/gateInfo';
import { keyGates } from './builder/gateKeys';
import {
  COLUMN, LABEL_WIDTH, MARKER_HEIGHT, ROW, appliedShare, columnLeft, cursorPosition, fieldWidth,
  followCursor, gapForMove, gateSpan, partAt, previewColumn, relocateGate, rowCenter,
} from './builder/geometry';
import type { Drop } from './builder/geometry';
import { useGateDrag } from './builder/useGateDrag';
import type { CancelReason, DragSource } from './builder/useGateDrag';
import './circuit-builder.css';

export interface CircuitBuilderProps {
  readonly circuit: Circuit;
  readonly step: number;
  readonly transition: Transition | null;
  readonly selected: number | null;
  readonly onInsert: (index: number, op: GateOp) => void;
  // `to` is an insertion gap in the original list, as in `moveGate`
  readonly onMove: (from: number, to: number, op: GateOp) => void;
  readonly onRemove: (index: number) => void;
  readonly onSelect: (index: number | null) => void;
  readonly onStep: (step: number) => void;
}

// a new object for every message, so that one sent with an edit can be told from an older one.
const SILENT = { text: '' };

interface FocusRequest {
  readonly index: number;
  readonly scroll: boolean;
}

function movedGate(circuit: Circuit, source: DragSource, qubit: number): GateOp {
  return source.kind === 'palette'
    ? createGate(source.name, qubit, circuit.numQubits)
    : relocateGate(circuit.operations[source.index], source.part, qubit);
}

export default function CircuitBuilder({
  circuit, step, transition, selected, onInsert, onMove, onRemove, onSelect, onStep,
}: CircuitBuilderProps) {
  const { numQubits, operations } = circuit;
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // the element inside the builder that has focus, kept if an edit removes it from the page
  const focusedElement = useRef<HTMLElement | null>(null);
  const lastArmed = useRef<GateName>('X');
  const lastQubit = useRef(0);
  const enterSlots = useRef(false);
  const [armed, setArmed] = useState<GateName | null>(null);
  const [slot, setSlot] = useState<Drop | null>(null);
  const [described, setDescribed] = useState<GateName | null>(null);
  const [focused, setFocused] = useState(0);
  const [showKeys, setShowKeys] = useState(false);
  // a new object each time, so asking always renders and never waits for a later edit
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [keyed, setKeyed] = useState(() => keyGates(operations, null));
  const [announcement, setAnnouncement] = useState(SILENT);
  const [heard, setHeard] = useState({ circuit, announcement });
  const announce = useCallback((text: string) => setAnnouncement({ text }), []);
  // an edit from here arrives together with its message; any other edit makes the last message old.
  if (heard.circuit !== circuit || heard.announcement !== announcement) {
    setHeard({ circuit, announcement });
    if (heard.circuit !== circuit && heard.announcement === announcement) setAnnouncement(SILENT);
  }

  const full = operations.length >= MAX_OPERATIONS;
  const blocked = useCallback((name: GateName): string | null => {
    if (full) return `This circuit is full at ${MAX_OPERATIONS} gates. Remove one to add another.`;
    if (isControlled(name) && numQubits < 2) return `${name} needs a second qubit. Add one to use it.`;
    return null;
  }, [full, numQubits]);
  const placing = armed !== null && blocked(armed) === null ? armed : null;
  // an edit elsewhere can rule out a gate that was already armed
  if (armed !== placing) {
    setArmed(null);
    setSlot(null);
    announce('Placement canceled.');
  }
  const gates = keyed.operations === operations ? keyed : keyGates(operations, keyed);
  if (gates !== keyed) setKeyed(gates);

  const disarm = useCallback(() => { setArmed(null); setSlot(null); }, []);
  const focusInside = (selector: string, options?: FocusOptions) => {
    rootRef.current?.querySelector<HTMLElement>(selector)?.focus(options);
  };
  const putBack = useCallback((name: GateName) => {
    focusInside(`[data-gate="${name}"]`);
    disarm();
    announce('Placement canceled.');
  }, [announce, disarm]);

  const insertAt = useCallback((name: GateName, { column, qubit }: Drop, scroll: boolean) => {
    const op = createGate(name, qubit, numQubits);
    lastQubit.current = qubit;
    setFocusRequest({ index: column, scroll });
    onInsert(column, op);
    onSelect(column);
    announce(`${gateLabel(op)} added as step ${column + 1}.`);
  }, [announce, numQubits, onInsert, onSelect]);

  const moveTo = useCallback((from: number, column: number, op: GateOp, scroll: boolean) => {
    if (column === from && op === operations[from]) {
      announce(`${gateLabel(op)} is still step ${from + 1}.`);
      return;
    }
    setFocusRequest({ index: column, scroll });
    onMove(from, gapForMove(from, column), op);
    onSelect(column);
    announce(`${gateLabel(op)} is now step ${column + 1}.`);
  }, [announce, onMove, onSelect, operations]);

  const removeAt = useCallback((index: number) => {
    setFocusRequest({ index: Math.min(index, operations.length - 2), scroll: true });
    onRemove(index);
    announce(`${gateLabel(operations[index])} removed.`);
  }, [announce, onRemove, operations]);

  const { drag, begin } = useGateDrag({
    rootRef, scrollRef, circuit,
    onLift: useCallback(() => { disarm(); setDescribed(null); }, [disarm]),
    onCancel: useCallback((reason: CancelReason) =>
      announce(reason === 'edit' ? 'Drag canceled.' : 'Drag canceled. The circuit is unchanged.'), [announce]),
    onDrop: (source, drop) => {
      if (source.kind === 'palette') {
        if (drop) insertAt(source.name, drop, false);
        else announce(`${source.name} was dropped outside the circuit, so nothing changed.`);
      } else if (drop) moveTo(source.index, drop.column, movedGate(circuit, source, drop.qubit), false);
      else removeAt(source.index);
    },
  });

  // keep keyboard focus on the gate that was just edited
  useLayoutEffect(() => {
    if (focusRequest === null) return;
    const selector = focusRequest.index < 0 ? '.cb-chip' : `[data-gate-index="${focusRequest.index}"]`;
    focusInside(selector, { preventScroll: focusRequest.index < 0 || !focusRequest.scroll });
  }, [focusRequest]);
  // an edit from elsewhere can remove the focused gate, position or step number
  useLayoutEffect(() => {
    const lost = focusedElement.current;
    if (lost === null || lost.isConnected) return;
    focusedElement.current = null;
    if (document.activeElement !== document.body) return;
    const kind = ['.cb-slot', '.cb-gate', '.cb-step'].find(selector => lost.matches(selector));
    const next = kind && rootRef.current?.querySelector<HTMLElement>(`${kind}[tabindex="0"]`);
    if (next) next.focus({ preventScroll: true });
    else focusInside(`[data-gate="${lastArmed.current}"]`, { preventScroll: true });
  });

  const cursor = cursorPosition(step, transition);
  const moving = transition !== null;
  const wasMoving = useRef(false);
  const view = useRef({ left: 0, width: 0 });
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const onScroll = () => { view.current.left = scroller.scrollLeft; };
    const observer = new ResizeObserver(([entry]) => { view.current.width = entry.contentRect.width; });
    observer.observe(scroller);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => { observer.disconnect(); scroller.removeEventListener('scroll', onScroll); };
  }, []);
  const holding = useRef(false);
  useLayoutEffect(() => { holding.current = drag !== null; });
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    // the board stays put under a gate that is being dragged
    if (!scroller || holding.current) return;
    // reading layout here would force it on every frame of playback, so the last known view comes first
    const { left: knownLeft, width } = view.current;
    if (width > 0 && followCursor(cursor, knownLeft, width) === knownLeft) { wasMoving.current = moving; return; }
    const left = followCursor(cursor, scroller.scrollLeft, scroller.clientWidth);
    // playback already moves smoothly frame by frame; only a jump needs its own easing
    const jump = !moving && !wasMoving.current && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    wasMoving.current = moving;
    if (left !== scroller.scrollLeft) scroller.scrollTo({ left, behavior: jump ? 'smooth' : 'instant' });
  }, [cursor, moving]);

  const pressPalette = useCallback((event: PointerEvent, name: GateName) => {
    begin(event, { kind: 'palette', name }, null);
  }, [begin]);
  const chooseFromPalette = useCallback((name: GateName, fromKeyboard: boolean) => {
    if (armed === name) { putBack(name); return; }
    lastArmed.current = name;
    setArmed(name);
    setSlot(null);
    onSelect(null);
    announce(`${name} ready to place. Choose a position on the circuit, or press Escape to stop.`);
    enterSlots.current = fromKeyboard;
  }, [announce, armed, onSelect, putBack]);
  // before the next key can arrive, so quick arrow presses are not lost
  useLayoutEffect(() => {
    if (placing !== null && enterSlots.current) focusInside('.cb-slot[tabindex="0"]');
    enterSlots.current = false;
  }, [placing]);

  const pressGate = useCallback((event: PointerEvent<HTMLButtonElement>, index: number) => {
    const op = operations[index];
    const box = event.currentTarget.getBoundingClientRect();
    const part = partAt(op, event.clientY - box.top);
    const held = part === 'control' && op.control !== null ? op.control : op.target;
    begin(event, { kind: 'board', index, part }, {
      x: box.left + COLUMN / 2, y: box.top + rowCenter(held - gateSpan(op).top),
    });
  }, [begin, operations]);
  const chooseGate = useCallback((index: number) => {
    onSelect(selected === index ? null : index);
    // safari does not focus a clicked button
    focusInside(`[data-gate-index="${index}"]`, { preventScroll: true });
  }, [onSelect, selected]);
  const gateKey = useCallback((event: KeyboardEvent, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const op = operations[index];
    const last = operations.length - 1;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      removeAt(index);
      return;
    }
    const shift = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const rows = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (event.shiftKey) {
      if (shift === undefined && rows === undefined) return;
      event.preventDefault();
      const column = Math.min(last, Math.max(0, index + (shift ?? 0)));
      const qubit = Math.min(numQubits - 1, Math.max(0, op.target + (rows ?? 0)));
      moveTo(index, column, relocateGate(op, 'target', qubit), true);
      return;
    }
    const next = shift !== undefined ? index + shift : { Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    focusInside(`[data-gate-index="${Math.min(last, Math.max(0, next))}"]`);
  }, [moveTo, numQubits, operations, removeAt]);

  const focusGate = useCallback((index: number | null, fromKeyboard: boolean) => {
    if (index !== null) setFocused(index);
    setShowKeys(fromKeyboard);
  }, []);

  const placeInSlot = useCallback((target: Drop) => {
    if (placing === null) return;
    disarm();
    insertAt(placing, target, true);
  }, [disarm, insertAt, placing]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      if (armed !== null) {
        event.stopPropagation();
        putBack(armed);
      } else if (selected !== null) onSelect(null);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && selected !== null && selected < operations.length) {
      event.preventDefault();
      removeAt(selected);
    }
  };

  const lifted = drag?.source.kind === 'board' ? drag.source.index : null;
  // an edit can leave the previewed position outside the circuit
  const landing = drag ? drag.drop : slot && slot.column <= operations.length && slot.qubit < numQubits ? slot : null;
  const landingGate = useMemo(() => {
    if (landing === null) return null;
    if (drag) return movedGate(circuit, drag.source, landing.qubit);
    return placing === null ? null : createGate(placing, landing.qubit, numQubits);
  }, [circuit, drag, landing, numQubits, placing]);
  const opened = landingGate && landing ? landing.column : null;
  const heldQubit = landingGate && landing ? landing.qubit : null;
  const tabStop = Math.min(focused, operations.length - 1);
  const height = numQubits * ROW;

  const hint = placing !== null ? `Placing ${placing}. Choose a position on the circuit.`
    : described !== null && !drag ? blocked(described) ?? `${GATE_INFO[described].title}. ${GATE_INFO[described].effect}`
      : showKeys && !drag ? 'Shift+arrow keys move this gate. Enter selects it. Delete removes it.'
        : full ? blocked('X')
          : numQubits < 2 ? 'CX and CZ need a second qubit.' : null;

  return <div ref={rootRef} className={`cb${drag ? ' cb-dragging' : ''}${placing ? ' cb-armed' : ''}`} role="group"
    aria-label="Circuit builder" onKeyDown={onKeyDown}
    onFocus={event => { focusedElement.current = event.target; }} onBlur={() => { focusedElement.current = null; }}>
    <GatePalette armed={placing} blocked={blocked} onPress={pressPalette} onChoose={chooseFromPalette} onDescribe={setDescribed} />
    <div className="cb-hint">
      <p>{hint ?? <>Drag a gate onto a wire, or select one and then choose a position.
        {operations.length > 0 && <span className="cb-touch-hint"> Hold a placed gate to move it.</span>}</>}</p>
      {placing !== null && <button type="button" className="cb-cancel" onClick={() => putBack(placing)}>Cancel</button>}
    </div>
    <p id={`${id}-gate`} hidden>Enter selects. Shift with the arrow keys moves the gate. Delete removes it.</p>
    <div ref={scrollRef} className="cb-scroll" onClick={() => { if (selected !== null) onSelect(null); }}>
      <div className="cb-canvas" style={{
        minWidth: LABEL_WIDTH + fieldWidth(operations.length), height: height + MARKER_HEIGHT,
        '--cb-column': `${COLUMN}px`, '--cb-label': `${LABEL_WIDTH}px`, '--cb-marker': `${MARKER_HEIGHT}px`,
      } as CSSProperties}>
        <div className="cb-labels" aria-hidden="true">
          {Array.from({ length: numQubits }, (_, qubit) =>
            <span key={qubit} className={heldQubit === qubit ? 'cb-label-on' : undefined} style={{ height: ROW }}>q{qubit}</span>)}
        </div>
        <div className="cb-field" style={{ height }}>
          {Array.from({ length: numQubits }, (_, qubit) =>
            <span key={qubit} className="cb-wire" aria-hidden="true" style={{ top: rowCenter(qubit) - 0.5 }} />)}
          <Playhead cursor={cursor} numQubits={numQubits} moving={moving} />
          {landingGate && landing && <Placeholder op={landingGate} column={landing.column} numQubits={numQubits} />}
          <div role="group" aria-label={`Circuit on ${numQubits} ${numQubits === 1 ? 'qubit' : 'qubits'}`}
            inert={placing !== null}>
            {operations.map((op, index) => <BoardGate key={gates.keys[index]} op={op} index={index}
              // a lifted gate is hidden, and waits where it would land so that a drop does not slide it there
              column={index === lifted ? opened ?? index : previewColumn(index, lifted, opened)}
              applied={appliedShare(index, cursor)} selected={selected === index} lifted={index === lifted}
              tabStop={index === tabStop} describedBy={`${id}-gate`}
              onPress={pressGate} onChoose={chooseGate} onKey={gateKey} onFocus={focusGate} />)}
          </div>
          {placing !== null && <PlacementSlots key={placing} name={placing} numQubits={numQubits} operations={operations.length}
            initialQubit={Math.min(lastQubit.current, numQubits - 1)} onPreview={setSlot} onPlace={placeInSlot} />}
          {operations.length === 0 && landing === null && <EmptyState numQubits={numQubits} />}
        </div>
        <StepMarkers operations={operations} step={step} onStep={onStep} />
      </div>
    </div>
    <p className="cb-announce" role="status">{announcement.text}</p>
    {drag && <DragGhost op={landingGate ?? movedGate(circuit, drag.source, 0)}
      part={drag.source.kind === 'board' ? drag.source.part : 'target'} point={drag.point}
      removing={drag.source.kind === 'board' && drag.drop === null} inside={drag.drop !== null} />}
  </div>;
}

function EmptyState({ numQubits }: { numQubits: number }) {
  return <div className="cb-empty">
    <span className="cb-empty-slot" aria-hidden="true" style={{ left: columnLeft(0), height: ROW }} />
    <p style={{ top: rowCenter(numQubits > 1 ? 1 : 0) }}>Drop the first gate on a wire. Every qubit starts in |0⟩.</p>
  </div>;
}
