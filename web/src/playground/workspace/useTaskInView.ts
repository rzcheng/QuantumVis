import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import type { Circuit } from '../types';

const GAP = 12;

// the gate card opens under the lesson and shortens it. a task that was on screen is scrolled,
// never focused, so that its prompt and its check button still show.
export function useTaskInView(scroller: RefObject<HTMLElement | null>, circuit: Circuit, selected: number | null) {
  const height = useRef(0);
  const editing = selected !== null;

  const keep = useCallback(() => {
    const lesson = scroller.current;
    if (lesson === null) return;
    const before = height.current;
    height.current = lesson.clientHeight;
    const [prompt, actions, nav] = ['.lp-task > p', '.lp-task-actions', '.lp-nav']
      .map(selector => lesson.querySelector(selector)?.getBoundingClientRect());
    if (!editing || !prompt || !actions || !nav) return;
    const top = lesson.getBoundingClientRect().top + lesson.clientTop;
    const floor = top + lesson.clientHeight - nav.height;
    const floorBefore = Math.max(floor, top + before - nav.height);
    // someone reading another part of the lesson is left there.
    if (prompt.bottom <= top || prompt.top >= floorBefore) return;
    const down = Math.max(0, actions.bottom + GAP - floor);
    lesson.scrollBy({ top: Math.min(down, prompt.top - top), behavior: 'instant' });
  }, [editing, scroller]);

  useLayoutEffect(keep, [keep, circuit, selected]);
  // the card also changes height by itself, when its matrix is shown.
  useLayoutEffect(() => {
    if (scroller.current === null) return;
    const observer = new ResizeObserver(keep);
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, [keep, scroller]);
}
