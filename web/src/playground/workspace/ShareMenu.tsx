import { useId, useRef, useState } from 'react';
import ShareControl from '../components/ShareControl';
import type { Circuit } from '../types';

export function ShareMenu({ circuit, step }: { circuit: Circuit; step: number }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);

  return <div className="pg-share"
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !open) return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }}>
    <button ref={trigger} type="button" aria-expanded={open} aria-controls={open ? panelId : undefined}
      onClick={() => setOpen(!open)}>Share</button>
    {open && <>
      <div className="pg-backdrop" onPointerDown={() => setOpen(false)} />
      <div id={panelId} className="pg-popover" role="group" aria-label="Share this circuit">
        <ShareControl circuit={circuit} step={step} />
      </div>
    </>}
  </div>;
}
