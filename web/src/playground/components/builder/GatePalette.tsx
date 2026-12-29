import { memo, useId } from 'react';
import type { PointerEvent } from 'react';
import type { GateName } from '../../types';
import { GATE_INFO, PALETTE_GROUPS } from './gateInfo';

interface GatePaletteProps {
  readonly armed: GateName | null;
  // why a gate cannot be used right now, or null when it can
  readonly blocked: (name: GateName) => string | null;
  readonly onPress: (event: PointerEvent, name: GateName) => void;
  readonly onChoose: (name: GateName, fromKeyboard: boolean) => void;
  readonly onDescribe: (name: GateName | null) => void;
}

function PaletteIcon({ name }: { name: GateName }) {
  if (name !== 'CX' && name !== 'CZ') return <span aria-hidden="true">{name}</span>;
  return <svg className="cb-pair-icon" width="26" height="34" viewBox="0 0 26 34" aria-hidden="true">
    <circle className="cb-dot" cx="13" cy="5" r="3.5" />
    <path className="cb-stroke" d={name === 'CX' ? 'M13 5V32M5 24H21' : 'M13 5V16'} />
    {name === 'CX' ? <circle className="cb-stroke" cx="13" cy="24" r="8" />
      : <>
        <rect className="cb-stroke" x="5" y="16" width="16" height="16" rx="2" />
        <text x="13" y="28.5" textAnchor="middle">Z</text>
      </>}
  </svg>;
}

export const GatePalette = memo(function GatePalette(
  { armed, blocked, onPress, onChoose, onDescribe }: GatePaletteProps,
) {
  const id = useId();
  return <div className="cb-palette" role="group" aria-label="Gates">
    {PALETTE_GROUPS.map(group => <div className="cb-group" role="group" aria-label={group.label} key={group.label}>
      {group.gates.map(name => {
        const reason = blocked(name);
        return <button key={name} type="button" className="cb-chip" data-gate={name}
          aria-label={`${name} gate`} aria-describedby={`${id}-${name}`}
          aria-pressed={armed === name} aria-disabled={reason !== null}
          onPointerDown={event => { if (reason === null) onPress(event, name); }}
          onPointerEnter={() => onDescribe(name)} onPointerLeave={() => onDescribe(null)}
          onFocus={() => onDescribe(name)} onBlur={() => onDescribe(null)}
          onClick={event => { if (reason === null) onChoose(name, event.detail === 0); }}>
          <PaletteIcon name={name} />
          <span id={`${id}-${name}`} hidden>{reason ?? `${GATE_INFO[name].title}. ${GATE_INFO[name].effect}`}</span>
        </button>;
      })}
    </div>)}
  </div>;
});
