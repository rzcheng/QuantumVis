import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import type { Circuit, GateName } from '../../types';
import { edgeScroll, resolveDrop } from './geometry';
import type { BoardFrame, Drop, GatePart, Point } from './geometry';

export type DragSource =
  | { readonly kind: 'palette'; readonly name: GateName }
  | { readonly kind: 'board'; readonly index: number; readonly part: GatePart };

export interface DragView {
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
  pointer: Point;
  dragging: boolean;
}

interface GateDragOptions {
  readonly rootRef: RefObject<HTMLElement | null>;
  readonly scrollRef: RefObject<HTMLElement | null>;
  readonly circuit: Circuit;
  readonly onLift: (source: DragSource) => void;
  readonly onDrop: (source: DragSource, drop: Drop | null) => void;
  readonly onCancel: (source: DragSource) => void;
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

  const cancel = useCallback(() => {
    const active = gesture.current;
    stop.current?.();
    if (active?.dragging) latest.current.onCancel(active.source);
  }, []);

  const begin = useCallback((event: ReactPointerEvent, source: DragSource, center: Point | null) => {
    if (event.button !== 0 || !event.isPrimary || gesture.current) return;
    const touch = event.pointerType === 'touch';
    const start = { x: event.clientX, y: event.clientY };
    const active: Gesture = {
      pointerId: event.pointerId, source, touch, start, pointer: start, dragging: false,
      offset: center ? { x: center.x - start.x, y: center.y - start.y } : { x: 0, y: touch ? -FINGER_LIFT : 0 },
    };
    gesture.current = active;
    let hold = 0;
    let frame = 0;
    let previous = 0;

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
    const show = () => setDrag({ source, point: ghostPoint(), drop: locate() });

    const tick = (now: number) => {
      const scroller = scrollRef.current;
      if (scroller) {
        const before = scroller.scrollLeft;
        scroller.scrollLeft += edgeScroll(active.pointer, frameOf(scroller), Math.min(40, now - previous));
        if (scroller.scrollLeft !== before) show();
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
    const finish = () => {
      window.clearTimeout(hold);
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', cancel);
      const root = rootRef.current;
      if (root?.hasPointerCapture(active.pointerId)) root.releasePointerCapture(active.pointerId);
      if (active.dragging) {
        // the browser may still send a click for this press
        suppressClick.current = true;
        window.setTimeout(() => { suppressClick.current = false; });
      }
      gesture.current = null;
      stop.current = null;
      setDrag(null);
    };
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== active.pointerId) return;
      // a mouse button released outside the window sends no pointerup
      if (!touch && move.buttons === 0) { cancel(); return; }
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
      finish();
      if (wasDragging) latest.current.onDrop(source, drop);
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (event.pointerId === active.pointerId) cancel();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };

    stop.current = finish;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', cancel);
    if (touch && source.kind === 'board') hold = window.setTimeout(lift, HOLD_MS);
  }, [cancel, rootRef, scrollRef]);

  // an edit from elsewhere, such as undo, makes the lifted index stale
  useEffect(() => cancel, [cancel, circuit]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // non-passive on purpose: stops the browser from turning a drag into a scroll
    const onTouchMove = (event: TouchEvent) => {
      if (gesture.current?.dragging && event.cancelable) event.preventDefault();
    };
    const onContextMenu = (event: Event) => { if (gesture.current?.touch) event.preventDefault(); };
    const onClick = (event: MouseEvent) => {
      if (!suppressClick.current) return;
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

  return { drag, begin };
}
