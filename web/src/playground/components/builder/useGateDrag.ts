import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { isControlled } from '../../model/circuit';
import { MAX_OPERATIONS } from '../../types';
import type { Circuit, GateName } from '../../types';
import { edgeScroll, resolveDrop, sameDrop } from './geometry';
import type { BoardFrame, Drop, GatePart, Point } from './geometry';

export type DragSource =
  | { readonly kind: 'palette'; readonly name: GateName }
  | { readonly kind: 'board'; readonly index: number; readonly part: GatePart };

export interface DragView {
  // the circuit `source` and `drop` refer to
  readonly circuit: Circuit;
  readonly source: DragSource;
  readonly point: Point;
  readonly drop: Drop | null;
}

interface Gesture {
  readonly pointerId: number;
  readonly source: DragSource;
  readonly touch: boolean;
  readonly start: Point;
  // from the pointer to the center of the ghost
  readonly offset: Point;
  circuit: Circuit;
  pointer: Point;
  dragging: boolean;
}

export type CancelReason = 'user' | 'edit';

interface GateDragOptions {
  readonly rootRef: RefObject<HTMLElement | null>;
  readonly scrollRef: RefObject<HTMLElement | null>;
  readonly circuit: Circuit;
  readonly onLift: (source: DragSource) => void;
  readonly onDrop: (source: DragSource, drop: Drop | null) => void;
  readonly onCancel: (reason: CancelReason) => void;
}

const MOUSE_SLOP = 4;
const TOUCH_SLOP = 8;
const HOLD_MS = 220;
// keeps a gate dragged out of the palette visible above the finger
const FINGER_LIFT = 38;

function frameOf(scroller: HTMLElement): BoardFrame {
  const { left, top, width, height } = scroller.getBoundingClientRect();
  return { left, top, width, height, scrollLeft: scroller.scrollLeft };
}

// a press can cause an edit before it moves: leaving the angle field commits the typed angle.
function stillValid(source: DragSource, before: Circuit, after: Circuit): boolean {
  if (source.kind === 'palette') {
    return after.operations.length < MAX_OPERATIONS && (after.numQubits > 1 || !isControlled(source.name));
  }
  const was = before.operations[source.index];
  const now = after.operations[source.index];
  return now !== undefined && now.name === was.name && now.target === was.target && now.control === was.control;
}

// pointer-event drag shared by the palette and the board. a touch on a placed gate must hold first,
// so a plain swipe still scrolls the board.
export function useGateDrag(options: GateDragOptions) {
  const { rootRef, scrollRef, circuit } = options;
  const [drag, setDrag] = useState<DragView | null>(null);
  const latest = useRef(options);
  const gesture = useRef<Gesture | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const suppressClick = useRef(false);
  useLayoutEffect(() => { latest.current = options; });

  const cancel = useCallback((reason: CancelReason) => {
    const active = gesture.current;
    stop.current?.();
    if (active?.dragging) latest.current.onCancel(reason);
  }, []);

  const begin = useCallback((event: ReactPointerEvent, source: DragSource, center: Point | null) => {
    if (event.button !== 0 || !event.isPrimary || gesture.current) return;
    const touch = event.pointerType === 'touch';
    const start = { x: event.clientX, y: event.clientY };
    const active: Gesture = {
      pointerId: event.pointerId, source, touch, start, circuit: latest.current.circuit, pointer: start, dragging: false,
      offset: center ? { x: center.x - start.x, y: center.y - start.y } : { x: 0, y: touch ? -FINGER_LIFT : 0 },
    };
    gesture.current = active;
    let hold = 0;
    let frame = 0;
    let previous = 0;
    let shown: Drop | null = null;

    const ghostPoint = (): Point => ({
      x: active.pointer.x + active.offset.x, y: active.pointer.y + active.offset.y,
    });
    const locate = (): Drop | null => {
      const scroller = scrollRef.current;
      if (!scroller) return null;
      const { numQubits, operations } = latest.current.circuit;
      return resolveDrop(ghostPoint(), frameOf(scroller), numQubits, operations.length,
        source.kind === 'board' ? source.index : null);
    };
    const show = () => {
      shown = locate();
      setDrag({ circuit: latest.current.circuit, source, point: ghostPoint(), drop: shown });
    };

    const tick = (now: number) => {
      const scroller = scrollRef.current;
      if (scroller) {
        const distance = edgeScroll(active.pointer, frameOf(scroller), Math.min(40, now - previous));
        if (distance !== 0) scroller.scrollLeft += distance;
        // the page or the board can scroll under a pointer that is not moving
        if (!sameDrop(locate(), shown)) show();
      }
      previous = now;
      frame = requestAnimationFrame(tick);
    };
    const lift = () => {
      active.dragging = true;
      window.clearTimeout(hold);
      // capture keeps the drag alive outside the window; a pointer that is already gone cannot be captured
      try { rootRef.current?.setPointerCapture(active.pointerId); } catch { /* pointerup or cancel follows */ }
      latest.current.onLift(source);
      previous = performance.now();
      frame = requestAnimationFrame(tick);
      show();
    };
    const ignoreClick = (released: boolean) => {
      suppressClick.current = true;
      const allow = () => { suppressClick.current = false; };
      // a click follows its pointerup at once
      if (released) { window.setTimeout(allow); return; }
      // a canceled drag leaves the button down, so its click is still to come
      const wait = new AbortController();
      const onRelease = (up: PointerEvent) => {
        if (up.pointerId !== active.pointerId) return;
        wait.abort();
        window.setTimeout(allow);
      };
      window.addEventListener('pointerup', onRelease, { signal: wait.signal });
      window.addEventListener('pointercancel', onRelease, { signal: wait.signal });
      // the release was never seen, and this is a new press
      window.addEventListener('pointerdown', () => { wait.abort(); allow(); }, { signal: wait.signal, capture: true });
    };
    const finish = (released = false) => {
      window.clearTimeout(hold);
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
      const root = rootRef.current;
      if (root?.hasPointerCapture(active.pointerId)) root.releasePointerCapture(active.pointerId);
      if (active.dragging) ignoreClick(released);
      gesture.current = null;
      stop.current = null;
      setDrag(null);
    };
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== active.pointerId) return;
      // a mouse button released outside the window sends no pointerup
      if (!touch && move.buttons === 0) { cancel('user'); return; }
      active.pointer = { x: move.clientX, y: move.clientY };
      if (!active.dragging) {
        const distance = Math.hypot(move.clientX - start.x, move.clientY - start.y);
        if (distance < (touch ? TOUCH_SLOP : MOUSE_SLOP)) return;
        if (touch && source.kind === 'board') { finish(); return; }
        lift();
      } else show();
    };
    const onUp = (up: PointerEvent) => {
      if (up.pointerId !== active.pointerId) return;
      active.pointer = { x: up.clientX, y: up.clientY };
      const drop = active.dragging ? locate() : null;
      const wasDragging = active.dragging;
      finish(true);
      if (wasDragging) latest.current.onDrop(source, drop);
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (event.pointerId === active.pointerId) cancel('user');
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancel('user');
    };
    const onBlur = () => cancel('user');

    stop.current = finish;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    if (touch && source.kind === 'board') hold = window.setTimeout(lift, HOLD_MS);
  }, [cancel, rootRef, scrollRef]);

  // an edit from elsewhere, such as undo, makes a lifted gate stale
  useLayoutEffect(() => {
    const active = gesture.current;
    if (active === null || active.circuit === circuit) return;
    if (active.dragging || !stillValid(active.source, active.circuit, circuit)) cancel('edit');
    else active.circuit = circuit;
  }, [cancel, circuit]);
  useEffect(() => () => stop.current?.(), []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // non-passive on purpose: stops the browser from turning a drag into a scroll
    const onTouchMove = (event: TouchEvent) => {
      if (gesture.current?.dragging && event.cancelable) event.preventDefault();
    };
    const onContextMenu = (event: Event) => { if (gesture.current?.touch) event.preventDefault(); };
    const onClick = (event: MouseEvent) => {
      // detail is 0 for a click made with the keyboard
      if (!suppressClick.current || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    };
    root.addEventListener('touchmove', onTouchMove, { passive: false });
    root.addEventListener('contextmenu', onContextMenu);
    root.addEventListener('click', onClick, true);
    return () => {
      root.removeEventListener('touchmove', onTouchMove);
      root.removeEventListener('contextmenu', onContextMenu);
      root.removeEventListener('click', onClick, true);
    };
  }, [rootRef]);

  // the render that brings a new circuit runs before the effect above can end the drag
  return { drag: drag !== null && drag.circuit === circuit ? drag : null, begin };
}
