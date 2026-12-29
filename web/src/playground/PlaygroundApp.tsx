import { useCallback, useEffect, useRef, useState } from 'react';
import { REPOSITORY } from '../data';
import AmplitudeView from './components/AmplitudeView';
import { BlochPanel } from './components/BlochSphere';
import CircuitBuilder from './components/CircuitBuilder';
import GateInspector from './components/GateInspector';
import LessonPanel from './components/LessonPanel';
import PlaybackControls, { FrameNote } from './components/PlaybackControls';
import WorkspaceToolbar from './components/WorkspaceToolbar';
import { LESSONS } from './lessons';
import { ErrorBoundary } from './workspace/ErrorBoundary';
import { GatePanel } from './workspace/GatePanel';
import { DEFAULT_START, readStart, type Start } from './workspace/initial';
import { ShareMenu } from './workspace/ShareMenu';
import { useFocusReturn } from './workspace/useFocusReturn';
import { useMediaQuery } from './workspace/useMediaQuery';
import { useTaskInView } from './workspace/useTaskInView';
import { useUndoKeys, useWorkspace } from './workspace/useWorkspace';
import './playground.css';

// keep in step with the two-column rule in playground.css.
const TWO_COLUMNS = '(min-width: 1100px)';
// wide enough for the frame note to sit beside the playback status.
const NOTE_IN_BAR = '(min-width: 1240px)';

interface LessonPlace {
  readonly id: string | null;
  readonly step: number;
}

function Workspace({ start }: { start: Start }) {
  const workspace = useWorkspace(start.circuit, start.step);
  const { circuit, selected, playback, load, select } = workspace;
  const [lesson, setLesson] = useState<LessonPlace>({ id: null, step: 0 });
  const twoColumns = useMediaQuery(TWO_COLUMNS);
  const noteInBar = useMediaQuery(NOTE_IN_BAR);
  const lessonScroll = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const hold = useFocusReturn(selected);
  const { undo: undoEdit, redo: redoEdit, canUndo, canRedo } = workspace;
  const undo = useCallback(() => { if (canUndo) { hold(); undoEdit(); } }, [canUndo, hold, undoEdit]);
  const redo = useCallback(() => { if (canRedo) { hold(); redoEdit(); } }, [canRedo, hold, redoEdit]);
  useUndoKeys(undo, redo);

  const openLesson = useCallback((id: string, step: number) => setLesson({ id, step }), []);
  const closeLesson = useCallback(() => setLesson({ id: null, step: 0 }), []);
  useEffect(() => { lessonScroll.current?.scrollTo({ top: 0, behavior: 'instant' }); }, [lesson]);

  useTaskInView(lessonScroll, circuit, selected);

  const inspector = <GatePanel compact={selected !== null && (!twoColumns || lesson.id !== null)}>
    <GateInspector circuit={circuit} selected={selected} onChange={workspace.replace}
      onRemove={index => { hold(true); workspace.remove(index); }}
      onDeselect={() => { hold(true); select(null); }} />
  </GatePanel>;

  const main = <div className="pg-main" key="main">
    <h2 className="pg-hidden">Circuit</h2>
    <div className="pg-tools">
      <WorkspaceToolbar circuit={circuit} canUndo={canUndo} canRedo={canRedo} travel={workspace.travel}
        onUndo={undo} onRedo={redo} onClear={workspace.clear}
        onQubits={workspace.setQubits} onLoad={load} />
      <ShareMenu circuit={circuit} step={playback.step} />
    </div>
    <CircuitBuilder circuit={circuit} step={playback.step} transition={playback.transition} selected={selected}
      onInsert={workspace.insert} onMove={workspace.move} onRemove={workspace.remove}
      onSelect={select} onStep={playback.seek} />
    {/* the settings are in the other column, far away in tab order. */}
    {twoColumns && selected !== null && <button type="button" className="pg-jump"
      onClick={() => root.current?.querySelector<HTMLElement>('.gi')?.focus()}>Go to gate details</button>}
    {!twoColumns && selected !== null && inspector}
    <div className="pg-playback"><PlaybackControls playback={playback} circuit={circuit} note={noteInBar} /></div>
    <h2 className="pg-hidden">State</h2>
    <div className="pg-views">
      <div className="pg-state" data-qubits={circuit.numQubits}>
        <BlochPanel state={playback.state} />
        <div className="surface pg-amplitudes">
          <AmplitudeView state={playback.state} />
        </div>
      </div>
    </div>
    {!noteInBar && <p className="pg-note"><FrameNote reducedMotion={playback.reducedMotion} /></p>}
  </div>;
  const side = <aside className="pg-side" key="side" aria-label="Lessons and gate details">
    <div className="pg-lessons" id="lessons" ref={lessonScroll}>
      <LessonPanel lessons={LESSONS} circuit={circuit} lessonId={lesson.id} stepIndex={lesson.step}
        onOpen={openLesson} onClose={closeLesson} onLoad={load} />
    </div>
    {twoColumns && inspector}
  </aside>;

  // in one column an open lesson is read before its circuit; the list of lessons comes last.
  return <div className="pg-workspace" ref={root}>{lesson.id === null ? [main, side] : [side, main]}</div>;
}

function LinkError({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return <div className="data-error pg-link-error" role="alert">
    <p><strong>The shared circuit could not be opened.</strong> {message} The Bell pair is loaded instead.</p>
    <button type="button" onClick={onDismiss}>Dismiss</button>
  </div>;
}

export default function PlaygroundApp() {
  const [start, setStart] = useState<Start>(() => readStart(window.location.href));
  const main = useRef<HTMLElement>(null);
  const dismiss = () => {
    setStart({ ...start, linkError: null });
    main.current?.focus({ preventScroll: true });
  };

  return <div className="page pg-page">
    <a className="skip-link" href="#main">Skip to content</a>
    <header>
      <a className="wordmark" href={import.meta.env.BASE_URL}>QuantumVis</a>
      <nav aria-label="Site">
        <a href="#lessons">Lessons</a>
        <a href={import.meta.env.BASE_URL}>Recorded results</a>
        <a href={REPOSITORY}>GitHub ↗</a>
      </nav>
    </header>
    <main id="main" tabIndex={-1} ref={main}>
      <div className="pg-intro">
        <h1>Quantum playground</h1>
        <p>Simulated in this browser in double precision. Automated tests compare the simulator with the Python CPU
          backend after each whole gate. Not a benchmark; no GPU involved.</p>
      </div>
      {start.linkError !== null && <LinkError message={start.linkError} onDismiss={dismiss} />}
      <ErrorBoundary onReset={() => setStart(DEFAULT_START)}><Workspace start={start} /></ErrorBoundary>
    </main>
    <footer><span>Ryan Cheng · Cornell ECE</span><div><a href={REPOSITORY}>Repository</a><a href={import.meta.env.BASE_URL}>Recorded CPU results</a></div></footer>
  </div>;
}
