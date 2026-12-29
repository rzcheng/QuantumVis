import { useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { DEFAULT_VIEW, orbit } from './projection';
import type { BlochView } from './projection';

const KEY_STEP = Math.PI / 24;
const KEYS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-KEY_STEP, 0],
  ArrowRight: [KEY_STEP, 0],
  ArrowUp: [0, KEY_STEP],
  ArrowDown: [0, -KEY_STEP],
};

// dragging by one radius turns the sphere by one radian.
export function useOrbit(view: BlochView, onView: (view: BlochView) => void, radius: number) {
  const drag = useRef<{ id: number; x: number; y: number; view: BlochView; start: BlochView } | null>(null);
  const [dragging, setDragging] = useState(false);

  const release = (event: PointerEvent<HTMLElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
  };

  return {
    dragging,
    handlers: {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (drag.current || !event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, view, start: view };
        setDragging(true);
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const from = drag.current;
        if (from?.id !== event.pointerId) return;
        const next = orbit(from.view, (event.clientX - from.x) / radius, (from.y - event.clientY) / radius);
        drag.current = { ...from, x: event.clientX, y: event.clientY, view: next };
        onView(next);
      },
      onPointerUp: release,
      // the browser took the gesture for scrolling: undo the few pixels already applied.
      onPointerCancel(event: PointerEvent<HTMLElement>) {
        if (drag.current?.id === event.pointerId) onView(drag.current.start);
        release(event);
      },
      onLostPointerCapture: release,
      onKeyDown(event: KeyboardEvent<HTMLElement>) {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const step = KEYS[event.key];
        if (step) onView(orbit(view, step[0], step[1]));
        else if (event.key === 'Home') onView(DEFAULT_VIEW);
        else return;
        event.preventDefault();
      },
    },
  };
}
