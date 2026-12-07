import { onScopeDispose } from 'vue';

/** How near an edge of a scroll area a drag starts to scroll it, in px. */
export const EDGE_ZONE = 56;
/** The fastest autoscroll, in px per frame, reached at the edge itself and past it. */
export const EDGE_SPEED = 18;

/** The box of a scroll area on the screen. */
interface Area {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * How far a drag at (`x`, `y`) scrolls the area `area` in one frame: negative up, positive down, 0 away from the edges and
 * outside the area's width (a pointer over another panel scrolls nothing). The speed grows with nearness to the edge and is the
 * greatest at the edge and past it (a pointer above the area scrolls it as fast as one at its rim).
 */
export function edgeStep(point: { x: number; y: number }, area: Area): number {
  if (point.x < area.left || point.x > area.right) {
    return 0;
  }
  const up = area.top + EDGE_ZONE - point.y;
  const down = point.y - (area.bottom - EDGE_ZONE);
  if (up > 0) {
    return -Math.min(EDGE_SPEED, Math.ceil((EDGE_SPEED * up) / EDGE_ZONE));
  }
  return down > 0 ? Math.min(EDGE_SPEED, Math.ceil((EDGE_SPEED * down) / EDGE_ZONE)) : 0;
}

/** What a drag drives: its pointer's place in, and the end of the drag. */
export interface EdgeScroll {
  /** The pointer is at (`x`, `y`) in the window: scrolls the area while it stays near its top or bottom edge, even if the pointer rests. */
  aim: (x: number, y: number) => void;
  /** The drag ended: the scrolling stops. */
  stop: () => void;
}

/**
 * The autoscroll of a drag over a list (the gallery's carry, a project row being moved): `aim` it from the drag's moves and `stop` it
 * when the drag ends. The area scrolls every animation frame by `edgeStep`, so its own `scroll` listeners (paging, the rows under the
 * pointer) follow. Stops by itself when the scope ends.
 */
export function useEdgeScroll(area: () => HTMLElement | null): EdgeScroll {
  let point = { x: 0, y: 0 };
  let frame = 0;

  function tick(): void {
    frame = 0;
    const el = area();
    if (el === null) {
      return;
    }
    const step = edgeStep(point, el.getBoundingClientRect());
    if (step !== 0) {
      el.scrollTop += step;
      frame = requestAnimationFrame(tick);
    }
  }

  function stop(): void {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  onScopeDispose(stop);
  return {
    aim: (x, y) => {
      point = { x, y };
      if (frame === 0) {
        frame = requestAnimationFrame(tick);
      }
    },
    stop,
  };
}
