import { Fragment, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { circuitsEqual } from '../model/circuit';
import type { Circuit, Lesson, LessonFocus, LessonStep, LessonTask } from '../types';
import './lesson-panel.css';

interface LessonPanelProps {
  readonly lessons: readonly Lesson[];
  readonly circuit: Circuit;
  readonly lessonId: string | null;
  readonly stepIndex: number;
  readonly onOpen: (lessonId: string, stepIndex: number) => void;
  readonly onClose: () => void;
  readonly onLoad: (circuit: Circuit, cursor: number) => void;
}

const FOCUS_LABEL: Readonly<Record<LessonFocus, string>> = {
  circuit: 'the circuit',
  bloch: 'the Bloch spheres',
  amplitudes: 'the amplitudes',
};
const FOCUS_TARGET: Readonly<Record<LessonFocus, string>> = {
  circuit: '.cb',
  bloch: '.bs-panel',
  amplitudes: '.av-view',
};
const VIEW_GAP = 12;

// brings a view between the sticky playback bar and the step buttons, then outlines it briefly.
function showView(focus: LessonFocus) {
  const view = document.querySelector<HTMLElement>(FOCUS_TARGET[focus]);
  if (!view) return;
  // the circuit sits above the playback bar, so nothing covers it.
  const covered = focus === 'circuit' ? 0 : document.querySelector('.pg-playback')?.getBoundingClientRect().height ?? 0;
  const card = view.closest<HTMLElement>('.surface') ?? view;
  const box = card.getBoundingClientRect();
  const nav = document.querySelector('.lp-nav');
  const floor = nav && getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().top : window.innerHeight;
  if (box.top < covered || box.bottom > floor) {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollBy({ top: box.top - covered - VIEW_GAP, behavior: still ? 'instant' : 'smooth' });
  }
  if (!view.hasAttribute('tabindex')) view.tabIndex = -1;
  view.focus({ preventScroll: true });
  const outline = { outlineStyle: 'solid', outlineWidth: '2px', outlineOffset: '3px' };
  card.animate([
    { ...outline, outlineColor: '#83c5ba' }, { ...outline, outlineColor: '#83c5ba', offset: 0.6 },
    { ...outline, outlineColor: 'transparent' },
  ], 1800);
}

// a heading that is off screen, or so low that its text is, goes to the top.
function showHeading(heading: HTMLElement | null) {
  if (!heading) return;
  heading.focus({ preventScroll: true });
  const { top } = heading.getBoundingClientRect();
  if (top < 0 || top > window.innerHeight / 2) heading.scrollIntoView({ block: 'start', behavior: 'instant' });
}

// how far back a failed check looks for a circuit that did meet the goal.
const LOOKBACK = 12;

const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? '' : 's'}`;

// lesson text writes e^{iφ}, (−1)^f(x) and U_f.
function withScripts(text: string): ReactNode {
  // split keeps the capture groups, so entries come in fours: plain, braced, call, subscript.
  return text.split(/\^(?:\{([^}]+)\}|(\w\(\w\)))|_(\w)/).map((part, index) => {
    if (index % 4 === 0 || part === undefined) return part;
    return index % 4 === 3 ? <sub key={index}>{part}</sub> : <sup key={index}>{part}</sup>;
  });
}

// browsers may break a line after `|` or `/`, which would split a ket or a fraction.
function Notation({ children }: { children: string }) {
  return children.split(/(\s+)/).map((word, index) => (/[|/√^_]/.test(word)
    ? <span className="lp-nowrap" key={index}>{withScripts(word)}</span>
    : <Fragment key={index}>{word}</Fragment>));
}

function checkTask(task: LessonTask, start: Circuit, circuit: Circuit): { met: boolean; message: string } {
  const { operations, numQubits } = circuit;
  if (task.check(circuit)) {
    const variation = circuitsEqual(circuit, task.solution) ? '' : ' It is not the sample solution, and it is just as valid.';
    return { met: true, message: `Correct. The circuit meets the goal with ${count(operations.length, 'operation')}.${variation}` };
  }
  if (circuitsEqual(circuit, start)) {
    return { met: false, message: 'This is still the circuit the step started with. Edit it, then check again.' };
  }
  if (numQubits !== task.solution.numQubits) {
    return { met: false, message: `This task needs ${count(task.solution.numQubits, 'qubit')} and your circuit has ${numQubits}.` };
  }
  for (let length = operations.length - 1; length >= Math.max(1, operations.length - LOOKBACK); length -= 1) {
    if (task.check({ numQubits, operations: operations.slice(0, length) })) {
      return { met: false, message: `Close. Stopping after operation ${length} would meet the goal, but what follows changes the result.` };
    }
  }
  return { met: false, message: 'Not yet. Step through the circuit and compare it with everything the task asks for, or open the hint.' };
}

function TaskSection({ step, task, circuit, onLoad }: {
  step: LessonStep; task: LessonTask; circuit: Circuit; onLoad: LessonPanelProps['onLoad'];
}) {
  const id = useId();
  const [feedback, setFeedback] = useState<{ circuit: Circuit; met: boolean; message: string; run: number } | null>(null);
  // a verdict describes one circuit, so an edit hides it.
  const current = feedback !== null && circuitsEqual(feedback.circuit, circuit) ? feedback : null;
  const report = (subject: Circuit, met: boolean, message: string) =>
    setFeedback(previous => ({ circuit: subject, met, message, run: (previous?.run ?? 0) + 1 }));

  const check = () => {
    const { met, message } = checkTask(task, step.circuit, circuit);
    report(circuit, met, message);
  };
  const showSolution = () => {
    const replaced = !circuitsEqual(circuit, task.solution);
    onLoad(task.solution, task.solution.operations.length);
    report(task.solution, false, replaced
      ? 'The sample solution is in the editor. Undo returns to your circuit.'
      : 'Your circuit is already the sample solution.');
  };

  // the gate card can leave little room, and an answer below it would go unseen.
  const result = useRef<HTMLDivElement>(null);
  const run = feedback?.run ?? 0;
  useEffect(() => {
    if (run > 0) result.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [run]);

  return <section className="lp-task" aria-labelledby={`${id}-task`}>
    <h4 id={`${id}-task`}>Task</h4>
    <p><Notation>{task.prompt}</Notation></p>
    <div className="lp-task-actions">
      <button type="button" className="lp-primary" onClick={check}>Check</button>
      <button type="button" onClick={showSolution}>Show solution</button>
    </div>
    <div className="lp-result" role="status" ref={result}>
      {current && <p key={current.run} className={current.met ? 'lp-met' : undefined}>
        {current.message}
      </p>}
    </div>
    <details className="lp-hint">
      <summary>Hint</summary>
      <p><Notation>{task.hint}</Notation></p>
    </details>
  </section>;
}

function StepMenu({ steps, index, onGo }: { steps: readonly LessonStep[]; index: number; onGo: (index: number) => void }) {
  return <details className="lp-progress">
    <summary>
      <span>Step {index + 1} of {steps.length}</span>
      <span className="lp-track" aria-hidden="true">
        {steps.map((step, position) => <span key={step.id} className={position <= index ? 'lp-reached' : undefined} />)}
      </span>
    </summary>
    <ol>
      {steps.map((step, position) => <li key={step.id}>
        <button type="button" aria-current={position === index ? 'step' : undefined} onClick={() => onGo(position)}>
          <span className="lp-number" aria-hidden="true">{position + 1}</span>
          <span>{step.title}{step.task && <span className="lp-tag"> (task)</span>}</span>
        </button>
      </li>)}
    </ol>
  </details>;
}

function LessonList({ lessons, onStart, returnTo }: {
  lessons: readonly Lesson[]; onStart: (lesson: Lesson) => void; returnTo: RefObject<string | null>;
}) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (returnTo.current === null) return;
    list.current?.querySelector<HTMLButtonElement>(`[data-lesson="${returnTo.current}"]`)?.focus();
    returnTo.current = null;
  }, [returnTo]);

  return <>
    <h2 className="lp-title">Guided lessons</h2>
    <p className="lp-lead">Each step loads a circuit to play and edit. Undo brings back the one you have now.</p>
    <ul className="lp-lessons" ref={list}>
      {lessons.map((lesson, index) => {
        const tasks = lesson.steps.filter(step => step.task).length;
        const key = `${id}-${lesson.id}`;
        return <li key={lesson.id}>
          <button type="button" data-lesson={lesson.id} onClick={() => onStart(lesson)}
            aria-labelledby={`${key}-title`} aria-describedby={`${key}-summary ${key}-size`}>
            <span className="lp-number" aria-hidden="true">{index + 1}</span>
            <span className="lp-lesson-title" id={`${key}-title`}>{lesson.title}</span>
            <span className="lp-summary" id={`${key}-summary`}><Notation>{lesson.summary}</Notation></span>
            <span className="lp-size" id={`${key}-size`}>
              {count(lesson.steps.length, 'step')}{tasks > 0 && `, ${count(tasks, 'task')}`}
            </span>
          </button>
        </li>;
      })}
    </ul>
  </>;
}

function StepBody({ step }: { step: LessonStep }) {
  return <div className="lp-body">
    {step.body.map((block, index) => <p key={index} className={block.kind === 'math' ? 'lp-math' : undefined}>
      <Notation>{block.text}</Notation>
    </p>)}
  </div>;
}

export default function LessonPanel({ lessons, circuit, lessonId, stepIndex, onOpen, onClose, onLoad }: LessonPanelProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);
  const returnTo = useRef<string | null>(null);
  // the step whose loading replaced an edited circuit. set once, then never again.
  const [replacedAt, setReplacedAt] = useState<string | null>(null);

  const lessonIndex = lessons.findIndex(lesson => lesson.id === lessonId);
  const lesson = lessonIndex < 0 ? null : lessons[lessonIndex];
  const index = lesson ? Math.min(Math.max(0, stepIndex), lesson.steps.length - 1) : 0;
  const step = lesson ? lesson.steps[index] : null;
  const stepId = step?.id;

  // only navigation made inside the panel takes focus.
  useEffect(() => {
    if (moveFocus.current) showHeading(heading.current);
    moveFocus.current = false;
  }, [stepId]);

  if (!lesson || !step) {
    return <div className="lp-root">
      <LessonList lessons={lessons} returnTo={returnTo} onStart={chosen => {
        moveFocus.current = true;
        onOpen(chosen.id, 0);
        onLoad(chosen.steps[0].circuit, chosen.steps[0].cursor);
      }} />
    </div>;
  }

  const load = (next: LessonStep) => {
    const known = [step.circuit, next.circuit, ...(step.task ? [step.task.solution] : [])];
    const edited = circuit.operations.length > 0 && !known.some(value => circuitsEqual(value, circuit));
    if (edited && replacedAt === null) setReplacedAt(next.id);
    onLoad(next.circuit, next.cursor);
  };
  const go = (target: Lesson, position: number) => {
    const next = target.steps[position];
    if (next.id === step.id) showHeading(heading.current);
    else moveFocus.current = true;
    onOpen(target.id, position);
    load(next);
  };
  const close = () => {
    returnTo.current = lesson.id;
    onClose();
  };

  const nextLesson: Lesson | undefined = lessons[lessonIndex + 1];
  const atEnd = index === lesson.steps.length - 1;
  const edited = !circuitsEqual(circuit, step.circuit);

  return <div className="lp-root lp-open">
    <div className="lp-header">
      <h2 className="lp-title">{lesson.title}</h2>
      <button type="button" className="lp-quiet" onClick={close}>All lessons</button>
    </div>
    <StepMenu key={`menu-${step.id}`} steps={lesson.steps} index={index} onGo={position => go(lesson, position)} />
    <h3 className="lp-step-title" ref={heading} tabIndex={-1}>{step.title}</h3>
    <div className="lp-notice" role="status">
      {replacedAt === step.id && !edited && <p>This step loaded its own circuit. Undo brings back your edited one.</p>}
    </div>
    <StepBody step={step} />
    <div className="lp-circuit-line">
      <button type="button" className="lp-look" onClick={() => showView(step.focus)}>Look at {FOCUS_LABEL[step.focus]}</button>
      <button type="button" className="lp-quiet" onClick={() => load(step)}>Reload circuit</button>
    </div>
    {step.task && <TaskSection key={step.id} step={step} task={step.task} circuit={circuit} onLoad={onLoad} />}
    <div className="lp-nav">
      <button type="button" disabled={index === 0} onClick={() => go(lesson, index - 1)}>Back</button>
      <button type="button" className="lp-quiet lp-return" onClick={() => showHeading(heading.current)}>Step text</button>
      {!atEnd && <button type="button" className="lp-primary" onClick={() => go(lesson, index + 1)}>Next</button>}
      {atEnd && nextLesson && <button type="button" className="lp-primary" aria-label={`Next lesson: ${nextLesson.title}`}
        onClick={() => go(nextLesson, 0)}>
        Next lesson<span className="lp-next-title">: {nextLesson.title}</span>
      </button>}
      {atEnd && !nextLesson && <button type="button" className="lp-primary" onClick={close}>Back to all lessons</button>}
    </div>
  </div>;
}
