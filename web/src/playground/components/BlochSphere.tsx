import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BlochVector, QuantumState } from '../types';
import { blochVectors } from '../sim/bloch';
import { COMPACT_LABELS, DEFAULT_VIEW, FULL_LABELS, project, rotationOf } from './bloch/projection';
import type { BlochView } from './bloch/projection';
import { describeVector, explainLengths, formatComponent, formatLength, isEntangled } from './bloch/readout';
import { FrameBack, FrameFront, FrameLabels } from './bloch/SphereFrame';
import { DropLine, StateArrow } from './bloch/StateArrow';
import { TipTrail } from './bloch/TipTrail';
import { useOrbit } from './bloch/useOrbit';
import { useMediaQuery } from '../workspace/useMediaQuery';
import './bloch-sphere.css';

export type { BlochView } from './bloch/projection';

function useWidth(initial: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => { if (element.clientWidth > 0) setWidth(element.clientWidth); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

export default function BlochSphere({ vector, label, view, onView }: {
  vector: BlochVector; label: string; view: BlochView; onView: (view: BlochView) => void;
}) {
  const { ref, width } = useWidth(280);
  const compact = width < 200;
  const labelSize = compact ? COMPACT_LABELS : FULL_LABELS;
  const radius = Math.max(40, width / 2 - labelSize.margin);
  const { azimuth, elevation } = view;
  const rotation = useMemo(() => rotationOf({ azimuth, elevation }), [azimuth, elevation]);
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const { dragging, handlers } = useOrbit(view, onView, radius);
  const { x, y, z } = vector;
  const entangled = isEntangled(vector);
  const near = project(rotation, vector).depth >= 0;
  const state = <>
    {!reducedMotion && <TipTrail x={x} y={y} z={z} rotation={rotation} radius={radius} />}
    <DropLine vector={vector} rotation={rotation} radius={radius} />
    <StateArrow vector={vector} rotation={rotation} radius={radius} />
  </>;

  return <div className={`bs-sphere ${compact ? 'bs-small' : ''}`}>
    <div ref={ref} className={`bs-stage ${dragging ? 'bs-dragging' : ''}`} tabIndex={0} role="group"
      aria-label={`Turn the view of ${label}`} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home" {...handlers}>
      <svg className="bs-svg" role="img" aria-label={describeVector(label, vector)}
        viewBox={`${-width / 2} ${-width / 2} ${width} ${width}`}>
        <FrameBack rotation={rotation} radius={radius} />
        {/* keyed so the trail survives passing behind the ball. */}
        {near ? [<FrameFront key="front" rotation={rotation} radius={radius} />, <g key="state">{state}</g>]
          : [<g key="state">{state}</g>, <FrameFront key="front" rotation={rotation} radius={radius} />]}
        <FrameLabels rotation={rotation} radius={radius} size={labelSize} vector={vector} />
      </svg>
    </div>
    <div className="bs-readout" aria-hidden="true">
      <p className="bs-name"><strong className="mono">{label}</strong>
        <span className={entangled ? 'bs-length bs-short' : 'bs-length'}>length <span className="mono">{formatLength(vector)}</span></span></p>
      <p className="bs-components mono">
        {([['x', x], ['y', y], ['z', z]] as const).map(([axis, value]) => <span key={axis}>
          <i>{axis}</i><span>{formatComponent(value)}</span></span>)}
      </p>
    </div>
  </div>;
}

export function BlochPanel({ state, numbering }: { state: QuantumState; numbering?: string }) {
  const [view, setView] = useState<BlochView>(DEFAULT_VIEW);
  const headingId = useId();
  const vectors = useMemo(() => blochVectors(state), [state]);
  return <div className="surface bs-panel" role="group" aria-labelledby={headingId}>
    <div className="bs-heading">
      {numbering && <span className="section-number">{numbering}</span>}
      <h3 id={headingId}>Bloch spheres</h3>
      <p>Drag to turn</p>
      <button type="button" onClick={() => setView(DEFAULT_VIEW)}>Reset view</button>
    </div>
    <div className="bs-grid" data-count={vectors.length}>
      {vectors.map((vector, qubit) => <BlochSphere key={qubit} vector={vector} label={`q${qubit}`} view={view} onView={setView} />)}
    </div>
    <p className="bs-explain">{explainLengths(vectors)}</p>
  </div>;
}
