import { useEffect, useId, useRef, useState } from 'react';
import { circuitsEqual } from '../model/circuit';
import { buildShareUrl } from '../model/share';
import type { Circuit } from '../types';
import './share-control.css';

interface Shared {
  readonly circuit: Circuit;
  readonly step: number | undefined;
}

type CopyResult = { readonly kind: 'copied'; readonly shared: Shared } | { readonly kind: 'manual' };

async function writeClipboard(text: string): Promise<boolean> {
  try {
    // clipboard is missing on insecure origins, whatever the dom types say.
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (!clipboard) return false;
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function ShareControl({ circuit, step }: { circuit: Circuit; step: number }) {
  const id = useId();
  const [includeStep, setIncludeStep] = useState(false);
  const [result, setResult] = useState<CopyResult | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const attempt = useRef(0);

  const last = circuit.operations.length;
  const sharedStep = includeStep ? step : undefined;
  const manual = result?.kind === 'manual';
  // the confirmation is about one exact link, so it goes away once the circuit or step moves on.
  const copied = result?.kind === 'copied'
    && result.shared.step === sharedStep && circuitsEqual(result.shared.circuit, circuit);

  const selectField = () => {
    field.current?.focus();
    field.current?.select();
  };
  useEffect(() => {
    if (manual) selectField();
  }, [manual]);
  useEffect(() => () => { attempt.current += 1; }, []);

  const copy = async () => {
    const current = ++attempt.current;
    setResult(previous => (previous?.kind === 'manual' ? previous : null));
    const success = await writeClipboard(buildShareUrl(window.location.href, circuit, sharedStep));
    if (current !== attempt.current) return;
    if (success) setResult({ kind: 'copied', shared: { circuit, step: sharedStep } });
    else {
      setResult({ kind: 'manual' });
      selectField();
    }
  };

  return <div className="sc-root">
    <div className="sc-actions">
      <button type="button" onClick={() => void copy()}>Copy link</button>
      <label className="sc-option">
        <input type="checkbox" checked={includeStep} onChange={event => setIncludeStep(event.target.checked)} />
        <span>Open at the current step <span className="sc-count">({step} of {last})</span></span>
      </label>
    </div>
    {manual && <div className="sc-manual">
      <label htmlFor={`${id}-link`}>Circuit link</label>
      <input ref={field} id={`${id}-link`} className="mono" type="text" readOnly spellCheck={false}
        value={buildShareUrl(window.location.href, circuit, sharedStep)}
        aria-describedby={`${id}-status`} onFocus={event => event.currentTarget.select()} />
    </div>}
    <p className="sc-status" id={`${id}-status`} role="status">
      {copied && <span className="sc-copied">Link copied.</span>}
      {manual && 'The browser did not allow copying. The link is selected above, ready to copy by hand.'}
    </p>
    <p className="sc-note">The link itself holds the whole circuit. Nothing is uploaded.</p>
  </div>;
}
