/** When any tooltip last closed (`performance.now()` ms); 0 before the first. */
let lastClosedAt = 0;

/** The delay before a tooltip appears. */
export const TOOLTIP_DELAY_MS = 400;
/** A tooltip opening within this time of the last one closing appears at once, like in desktop apps. */
export const TOOLTIP_WARM_MS = 300;

/** How long the hint of a long press stays after the finger lifts, in ms (it is read once the finger no longer covers it). */
export const TOUCH_HINT_MS = 1500;

/** Records that a tooltip just closed. */
export function noteTooltipClosed(now: number = performance.now()): void {
  lastClosedAt = now;
}

/** How long to wait before showing a tooltip armed at `now`: nothing right after another closed. */
export function tooltipDelay(now: number = performance.now()): number {
  return now - lastClosedAt < TOOLTIP_WARM_MS ? 0 : TOOLTIP_DELAY_MS;
}

/**
 * Whether a floating menu stands open that does not hold `target`: a hint of a control behind it would be drawn over its rows (a
 * tile's hint over the frame menu), so it stays down; the hint of a row inside the menu is unaffected.
 */
export function menuCoversTarget(target: Element | null): boolean {
  return (
    document.querySelector('.c-menu:not(.c-menu_inline)') !== null &&
    target?.closest('.c-menu') == null
  );
}

/** The hide of the tooltip that is open now, if one is. */
let openHide: (() => void) | null = null;

/**
 * A tooltip is about to show: the one that is open goes down first, so two never stand at once (a tile's focus hint that
 * outlived its viewer beside the hover hint of another control).
 */
export function claimTooltip(hide: () => void): void {
  const previous = openHide;
  openHide = hide;
  if (previous !== null && previous !== hide) {
    previous();
  }
}

/** The tooltip that hid itself lets go of its claim. */
export function releaseTooltip(hide: () => void): void {
  if (openHide === hide) {
    openHide = null;
  }
}

/** Set by a key press, cleared by the next pointer move: the pointer has not moved since the keys last worked. */
let still = false;
const waiters = new Set<() => void>();

/**
 * Whether the pointer has not moved since a key was last pressed. A pointer at rest where a list opened by a key put a row
 * under it is «over» that row for the browser, but the user never pointed at it: its tooltip would cover the rows below.
 */
export function pointerIsStill(): boolean {
  return still;
}

/** Runs `run` once the pointer next moves (a moving pointer says «over» a moment before «move»); the returned function cancels. */
export function afterPointerMoves(run: () => void): () => void {
  waiters.add(run);
  return () => {
    waiters.delete(run);
  };
}

function onKey(event: KeyboardEvent): void {
  if (!event.repeat) {
    still = true;
  }
}

function onMove(): void {
  still = false;
  const due = [...waiters];
  waiters.clear();
  for (const run of due) {
    run();
  }
}

// one pair of listeners for the page, in the capture phase so no handler's stopPropagation hides a key or a move
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointermove', onMove, true);
}

/** Forgets the last close and the key press (tests start every case cold). */
export function resetTooltipState(): void {
  lastClosedAt = 0;
  still = false;
  openHide = null;
  waiters.clear();
}
