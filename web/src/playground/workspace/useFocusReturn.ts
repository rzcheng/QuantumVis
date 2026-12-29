import { useCallback, useLayoutEffect, useRef } from 'react';

interface Held {
  readonly element: HTMLElement;
  readonly keyboard: boolean;
  readonly leaving: boolean;
  readonly gate: number;
}

// an edit can unmount or reorder the focused control, which drops focus to the page body.
// `hold` before the edit; once it has rendered, focus goes back to the control or to the nearest gate.
export function useFocusReturn(selected: number | null) {
  const held = useRef<Held | null>(null);

  // `leaving` also gives up a control that is still there, for buttons that close their own panel.
  const hold = useCallback((leaving = false) => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element === document.body) return;
    const own = element.closest<HTMLElement>('[data-gate-index]')?.dataset.gateIndex;
    held.current = {
      element, leaving, keyboard: element.matches(':focus-visible'),
      gate: own === undefined ? selected ?? 0 : Number(own),
    };
  }, [selected]);

  useLayoutEffect(() => {
    const before = held.current;
    held.current = null;
    if (before === null) return;
    const { element, keyboard, leaving, gate } = before;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (!lost && !(leaving && keyboard)) return;
    const options = { preventScroll: !keyboard };
    if (!leaving && element.isConnected) return element.focus(options);
    const count = document.querySelectorAll('[data-gate-index]').length;
    const nearest = Math.min(selected ?? gate, count - 1);
    document.querySelector<HTMLElement>(count === 0 ? '.cb-chip' : `[data-gate-index="${nearest}"]`)?.focus(options);
  });

  return hold;
}
