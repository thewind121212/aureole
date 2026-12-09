import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Where the viewer left the corner window: its width and the screen edges it keeps to. */
export interface CornerFrame {
  width: number;
  x: "left" | "right";
  y: "top" | "bottom";
  /** Distance from the `x` edge. */
  dx: number;
  /** Distance from the `y` edge. */
  dy: number;
}

interface Box {
  left: number;
  top: number;
  width: number;
}

interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type Handle = "nw" | "ne" | "sw" | "se";

type Gesture =
  | { kind: "move"; pointerId: number; from: Box; x: number; y: number; moving: boolean; box: Box | null }
  | { kind: "resize"; pointerId: number; handle: Handle; from: Box; box: Box | null }
  | { kind: "pinch"; from: Box; distance: number; box: Box | null };

const FRAME_KEY = "aureole.miniWindow";
const RATIO = 16 / 9;
// Matches space(5), the window's distance from the screen edge before it was ever moved.
const GAP = 20;
// Let go this close to an edge and the window settles against it.
const SNAP = 28;
const MIN_WIDTH = 240;
const MAX_WIDTH = 1280;
// A press has to travel this far before it moves the window, so a tap stays a tap.
const DRAG_FROM = 4;
const WHEEL_STEP_LIMIT = 25;
const WHEEL_ZOOM = 0.01;
const WHEEL_SAVE_MS = 250;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** The part of the screen the window may use: below the navbar, a gap in from every edge. */
function area(): Area {
  // Fixed boxes are placed inside the scrollbars, which innerWidth would count.
  const { clientWidth, clientHeight } = document.documentElement;
  const navBottom = Math.max(0, document.querySelector("header")?.getBoundingClientRect().bottom ?? 0);
  return { left: GAP, top: navBottom + GAP, right: clientWidth - GAP, bottom: clientHeight - GAP };
}

function widthLimits(room: Area): { min: number; max: number } {
  const max = Math.max(0, Math.min(MAX_WIDTH, room.right - room.left, (room.bottom - room.top) * RATIO));
  return { min: Math.min(MIN_WIDTH, max), max };
}

function fit(box: Box, room: Area): Box {
  const { min, max } = widthLimits(room);
  const width = clamp(box.width, min, max);
  return {
    width,
    left: clamp(box.left, room.left, room.right - width),
    top: clamp(box.top, room.top, room.bottom - width / RATIO),
  };
}

function snap(box: Box, room: Area): Box {
  const height = box.width / RATIO;
  let { left, top } = box;
  if (left - room.left < SNAP) left = room.left;
  else if (room.right - (left + box.width) < SNAP) left = room.right - box.width;
  if (top - room.top < SNAP) top = room.top;
  else if (room.bottom - (top + height) < SNAP) top = room.bottom - height;
  return { ...box, left, top };
}

function toBox(frame: CornerFrame): Box {
  const { clientWidth, clientHeight } = document.documentElement;
  const height = frame.width / RATIO;
  return {
    width: frame.width,
    left: frame.x === "left" ? frame.dx : clientWidth - frame.dx - frame.width,
    top: frame.y === "top" ? frame.dy : clientHeight - frame.dy - height,
  };
}

/** Keeps to the nearest edges, so a window resize leaves it in the same corner. */
function toFrame(box: Box, room: Area): CornerFrame {
  const { clientWidth, clientHeight } = document.documentElement;
  const height = box.width / RATIO;
  const x = box.left + box.width / 2 < clientWidth / 2 ? "left" : "right";
  const y = box.top + height / 2 < (room.top + room.bottom) / 2 ? "top" : "bottom";
  return {
    width: Math.round(box.width),
    x,
    y,
    dx: Math.round(x === "left" ? box.left : clientWidth - box.left - box.width),
    dy: Math.round(y === "top" ? box.top : clientHeight - box.top - height),
  };
}

/** Grows or shrinks the window while the corner it keeps to stays put. */
function resizeFrom(box: Box, width: number, room: Area): Box {
  const frame = toFrame(box, room);
  const { min, max } = widthLimits(room);
  return fit(toBox({ ...frame, width: clamp(width, min, max) }), room);
}

function loadFrame(): CornerFrame | null {
  try {
    const raw = window.localStorage.getItem(FRAME_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CornerFrame>;
    const numbers = [value.width, value.dx, value.dy];
    if (!numbers.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
    if (value.x !== "left" && value.x !== "right") return null;
    if (value.y !== "top" && value.y !== "bottom") return null;
    return value as CornerFrame;
  } catch {
    return null;
  }
}

function saveFrame(frame: CornerFrame): void {
  try {
    window.localStorage.setItem(FRAME_KEY, JSON.stringify(frame));
  } catch {
    // Private windows may refuse storage; the window still moves, it just is not remembered.
  }
}

function isHandle(value: string | undefined): value is Handle {
  return value === "nw" || value === "ne" || value === "sw" || value === "se";
}

/**
 * Lets the viewer move the corner window and change its size, and remembers
 * both in this browser. Drag it by any spot that is not a button; drag a
 * corner, pinch, or hold Ctrl and scroll to change its size.
 */
export function useCornerFrame(cornerRef: RefObject<HTMLDivElement | null>): {
  /** The corner that faces the middle of the screen, where the resize grip shows. */
  grip: Handle;
  /** Puts the window back inside the screen; call before it opens. */
  refit: () => void;
} {
  const frameRef = useRef<CornerFrame | null>(null);
  const [anchor, setAnchor] = useState<Pick<CornerFrame, "x" | "y">>({ x: "right", y: "bottom" });

  const show = useCallback(
    (box: Box) => {
      const corner = cornerRef.current;
      if (!corner) return;
      const { style } = corner;
      style.left = `${box.left}px`;
      style.top = `${box.top}px`;
      style.width = `${box.width}px`;
      style.right = "auto";
      style.bottom = "auto";
    },
    [cornerRef],
  );

  const refit = useCallback(() => {
    if (frameRef.current) show(fit(toBox(frameRef.current), area()));
  }, [show]);

  useLayoutEffect(() => {
    const frame = loadFrame();
    if (!frame) return;
    frameRef.current = frame;
    setAnchor({ x: frame.x, y: frame.y });
    refit();
  }, [refit]);

  useEffect(() => {
    const corner = cornerRef.current;
    if (!corner) return;
    let gesture: Gesture | null = null;
    const touches = new Map<number, { x: number; y: number }>();
    let wheelBox: Box | null = null;
    let wheelTimer = 0;

    const current = (): Box => {
      const rect = corner.getBoundingClientRect();
      return { left: rect.left, top: rect.top, width: rect.width };
    };
    const commit = (box: Box) => {
      const room = area();
      const settled = fit(snap(box, room), room);
      const frame = toFrame(settled, room);
      frameRef.current = frame;
      saveFrame(frame);
      setAnchor({ x: frame.x, y: frame.y });
      show(settled);
    };
    const touchDistance = () => {
      const [a, b] = [...touches.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const finish = () => {
      if (gesture?.box) commit(gesture.box);
      gesture = null;
      corner.removeAttribute("data-moving");
      corner.removeAttribute("data-resizing");
    };

    const onDown = (event: PointerEvent) => {
      if (!corner.hasAttribute("data-open")) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      if (event.pointerType === "touch") {
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (touches.size === 2) {
          // A second finger turns whatever the first one started into a pinch.
          const from = gesture?.box ?? current();
          gesture = { kind: "pinch", from, distance: touchDistance(), box: null };
          corner.setAttribute("data-resizing", "");
          return;
        }
      }
      if (gesture) return;
      const handle = target?.closest<HTMLElement>("[data-handle]")?.dataset.handle;
      if (isHandle(handle)) {
        event.preventDefault();
        gesture = { kind: "resize", pointerId: event.pointerId, handle, from: current(), box: null };
        corner.setAttribute("data-resizing", "");
        return;
      }
      if (target?.closest("button, a, input, [role='slider']")) return;
      gesture = {
        kind: "move",
        pointerId: event.pointerId,
        from: current(),
        x: event.clientX,
        y: event.clientY,
        moving: false,
        box: null,
      };
    };

    const onMove = (event: PointerEvent) => {
      if (touches.has(event.pointerId)) touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (!gesture) return;
      const room = area();
      if (gesture.kind === "pinch") {
        if (touches.size < 2 || gesture.distance === 0) return;
        const { from } = gesture;
        const { min, max } = widthLimits(room);
        const width = clamp((from.width * touchDistance()) / gesture.distance, min, max);
        // Grows from its middle, under the fingers.
        const middleX = from.left + from.width / 2;
        const middleY = from.top + from.width / RATIO / 2;
        gesture.box = fit({ width, left: middleX - width / 2, top: middleY - width / RATIO / 2 }, room);
        show(gesture.box);
        return;
      }
      if (event.pointerId !== gesture.pointerId) return;
      if (gesture.kind === "move") {
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (!gesture.moving) {
          if (Math.hypot(dx, dy) < DRAG_FROM) return;
          gesture.moving = true;
          corner.setAttribute("data-moving", "");
        }
        gesture.box = fit({ ...gesture.from, left: gesture.from.left + dx, top: gesture.from.top + dy }, room);
        show(gesture.box);
        return;
      }
      // The corner across from the grabbed one stays where it is.
      const { from, handle } = gesture;
      const west = handle.endsWith("w");
      const north = handle.startsWith("n");
      const fixedX = west ? from.left + from.width : from.left;
      const fixedY = north ? from.top + from.width / RATIO : from.top;
      const wanted = Math.max(Math.abs(event.clientX - fixedX), Math.abs(event.clientY - fixedY) * RATIO);
      const roomX = west ? fixedX - room.left : room.right - fixedX;
      const roomY = north ? fixedY - room.top : room.bottom - fixedY;
      const { min, max } = widthLimits(room);
      const width = clamp(wanted, min, Math.min(max, roomX, roomY * RATIO));
      gesture.box = fit(
        { width, left: west ? fixedX - width : fixedX, top: north ? fixedY - width / RATIO : fixedY },
        room,
      );
      show(gesture.box);
    };

    const onUp = (event: PointerEvent) => {
      touches.delete(event.pointerId);
      if (!gesture) return;
      if (gesture.kind === "pinch") {
        if (touches.size < 2) finish();
        return;
      }
      if (event.pointerId === gesture.pointerId) finish();
    };

    // Ctrl and the scroll wheel, or a pinch on a touchpad, which the browser sends the same way.
    const onWheel = (event: WheelEvent) => {
      if (!corner.hasAttribute("data-open") || !event.ctrlKey || gesture) return;
      event.preventDefault();
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      const step = clamp(event.deltaY * lines, -WHEEL_STEP_LIMIT, WHEEL_STEP_LIMIT);
      const room = area();
      const from = wheelBox ?? current();
      wheelBox = resizeFrom(from, from.width * Math.exp(-step * WHEEL_ZOOM), room);
      show(wheelBox);
      window.clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(() => {
        if (wheelBox) commit(wheelBox);
        wheelBox = null;
      }, WHEEL_SAVE_MS);
    };

    const onResize = () => {
      if (!gesture) refit();
    };

    corner.addEventListener("pointerdown", onDown);
    corner.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(wheelTimer);
      corner.removeEventListener("pointerdown", onDown);
      corner.removeEventListener("wheel", onWheel);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("resize", onResize);
    };
  }, [cornerRef, refit, show]);

  const grip: Handle = `${anchor.y === "bottom" ? "n" : "s"}${anchor.x === "right" ? "w" : "e"}`;
  return { grip, refit };
}
