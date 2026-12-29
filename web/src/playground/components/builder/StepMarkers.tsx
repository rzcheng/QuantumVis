import { memo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { gateLabel } from '../../model/circuit';
import type { GateOp } from '../../types';
import { columnLeft } from './geometry';

interface StepMarkersProps {
  readonly operations: readonly GateOp[];
  readonly step: number;
  readonly onStep: (step: number) => void;
}

// step 0 stays in the sticky corner; step k sits under column k - 1.
export const StepMarkers = memo(function StepMarkers({ operations, step, onStep }: StepMarkersProps) {
  const [focused, setFocused] = useState<number | null>(null);
  const last = operations.length;
  const tabStop = Math.min(focused ?? step, last);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = { ArrowLeft: tabStop - 1, ArrowRight: tabStop + 1, Home: 0, End: last }[event.key];
    if (next === undefined || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const marker = Math.min(last, Math.max(0, next));
    event.currentTarget.querySelector<HTMLElement>(`[data-step="${marker}"]`)?.focus();
  };

  const marker = (value: number) => <button key={value} type="button" data-step={value}
    className={`cb-step${value <= step ? ' cb-step-done' : ''}`} tabIndex={value === tabStop ? 0 : -1}
    aria-current={value === step ? 'step' : undefined}
    aria-label={value === 0 ? 'Go to step 0: initial state' : `Go to step ${value}: after ${gateLabel(operations[value - 1])}`}
    style={value === 0 ? undefined : { left: columnLeft(value - 1) }}
    onFocus={() => setFocused(value)} onClick={event => { event.stopPropagation(); onStep(value); }}>
    <span>{value}</span>
  </button>;

  return <div className="cb-steps" role="group" aria-label="Steps" onKeyDown={onKeyDown}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null); }}>
    <div className="cb-step-corner">{marker(0)}</div>
    <div className="cb-step-field">{operations.map((_, index) => marker(index + 1))}</div>
  </div>;
});
