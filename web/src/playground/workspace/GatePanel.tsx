import { useState, type ReactNode } from 'react';

// where space is short the matrix waits behind a button, so the circuit and its state stay in view.
export function GatePanel({ compact, children }: { compact: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <div className={`pg-gate${compact ? ' pg-gate-compact' : ''}`} data-matrix={open || !compact}>
    {children}
    {compact && <button type="button" className="pg-gate-more" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? 'Hide matrix' : 'Show matrix'}
    </button>}
  </div>;
}
