import { computed, onScopeDispose, ref, watch } from 'vue';

import { trackPress } from '../../lib/index.ts';
import { borderX, gripAt, paneAxis, splitFrom } from './compare.ts';
import { onButton, pointIn } from './view-point.ts';
import { screenBox } from './zoom.ts';

import type { Press } from '../../lib/index.ts';
import type { PaneAxis } from './compare.ts';
import type { ZoomState } from './use-zoom.ts';
import type { ScreenBox, Size } from './zoom.ts';
import type { Ref } from 'vue';

/** What the stage's comparison reads of its owner. */
export interface CompareEnv {
  /** The element that holds the panes (the stage's area above the footer), measured to choose the axis. */
  panes: Ref<HTMLElement | null>;
  /** The first pane: its padding is the room kept around a picture at fit. */
  view: Ref<HTMLElement | null>;
  zoom: ZoomState;
  /** The common box: the first frame's pixel size. */
  size: () => Size | undefined;
  /** The sizes of both frames (the axis is chosen by how they fit). */
  frames: () => readonly Size[];
  /** Two panes are drawn (`mode` «Поруч»). */
  side: () => boolean;
  /** Asks for another place of the border, 0 to 1 of the picture's width. */
  split: (value: number) => void;
  /** Where the border stands now, 0 to 1 of the picture's width. */
  current: () => number;
}

/** How long after a double tap zoomed the click of its second tap is still that tap's, in ms. */
const TAP_CLICK_MS = 300;

/** The measured area of the panes, the first pane's padding (the room kept around a picture) and its height, kept right on a resize. */
function useMeasured(env: CompareEnv) {
  const area = ref<Size>({ width: 0, height: 0 });
  const inset = ref(0);
  const viewHeight = ref(0);

  function measure(): void {
    const element = env.panes.value;
    if (element !== null) {
      area.value = { width: element.clientWidth, height: element.clientHeight };
    }
    const view = env.view.value;
    inset.value = view === null ? 0 : Number.parseFloat(getComputedStyle(view).paddingLeft) || 0;
    viewHeight.value = view?.clientHeight ?? 0;
  }

  watch(
    env.panes,
    (element, _before, onCleanup) => {
      if (element === null || typeof ResizeObserver === 'undefined') {
        return;
      }
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      onCleanup(() => {
        observer.disconnect();
      });
    },
    { flush: 'post' },
  );

  return { area, inset, viewHeight };
}

/**
 * The press on the border: it puts the border where the pointer is (`put`, now and on every move) until the press ends, and Esc or a
 * right click put it back where it stood before the press. `done` runs when the press has ended, however it ended.
 */
function followBorder(
  event: PointerEvent,
  env: CompareEnv,
  put: (event: PointerEvent) => unknown,
  done: () => void,
): Press {
  const from = env.current();
  put(event);
  return trackPress(event, {
    captureEl: event.currentTarget as HTMLElement,
    onMove: (next) => {
      put(next);
    },
    onEnd: ({ how }) => {
      done();
      if (how === 'esc' || how === 'right') {
        env.split(from);
      }
    },
  });
}

/**
 * The comparison's layout and border for `c-image-stage`: the axis of two panes (`paneAxis`, chosen on the measured
 * area and the padding of the first pane, so it follows a resize), the picture's box on the screen and the border in it,
 * and the pointer: a drag that starts on the border moves it (`dragBorder`, a `trackPress`: Esc or a right click put the border
 * back, a lost capture or a blur ends the drag where it is), a click elsewhere at fit puts it there (`clickAt`); when zoomed a
 * drag elsewhere pans, which is the zoom's own.
 */
export function useCompare(env: CompareEnv) {
  const { area, inset, viewHeight } = useMeasured(env);
  let press: Press | undefined;
  onScopeDispose(() => press?.stop());

  const axis = computed<PaneAxis>(() =>
    env.side() && area.value.width > 0 && env.frames().length > 0
      ? paneAxis(env.frames(), area.value, inset.value)
      : 'row',
  );

  const box = computed<ScreenBox | undefined>(() => {
    const size = env.size();
    return size === undefined ? undefined : screenBox(env.zoom.zoom.value, size);
  });

  const dragging = ref(false);

  /** Puts the border where the pointer is along the picture (an event over `view`); `onPicture`: only when it is on the picture. Tells whether it did. */
  function setFrom(event: MouseEvent, onPicture = false): boolean {
    const at = box.value;
    if (at === undefined) {
      return false;
    }
    const { x, y } = pointIn(env.view.value, null, event);
    const inside = x >= at.x && x <= at.x + at.width && y >= at.y && y <= at.y + at.height;
    if (onPicture && !inside) {
      return false;
    }
    env.split(splitFrom(at, x));
    return true;
  }

  // the border from before a first click: a double click's first click moves it, the zoom puts it back
  let before: number | undefined;
  // when the zoom last put it back: a double tap's second `click` comes right after, with a count of one, and must not move it again
  let undoneAt = Number.NEGATIVE_INFINITY;

  return {
    axis,
    box,
    dragging,
    /** The border's x in the view, in px, for `split` of the picture. */
    borderAt: (split: number): number | undefined =>
      box.value === undefined ? undefined : borderX(box.value, split),
    /** The grip's place down the border, in px: the middle of the part of the picture in view. */
    gripY: computed<number | undefined>(() =>
      box.value === undefined ? undefined : gripAt(box.value, viewHeight.value),
    ),
    /** A press on the border: the view's pan does not see it, the border follows the pointer until it is released, and Esc or a right click puts it back. */
    dragBorder(event: PointerEvent): void {
      event.stopPropagation();
      before = undefined;
      if (event.button !== 0) {
        return;
      }
      press?.stop();
      dragging.value = true;
      press = followBorder(event, env, setFrom, () => {
        press = undefined;
        dragging.value = false;
      });
    },
    /** A click on the picture: at fit it puts the border there (a zoomed picture is panned, not clicked; the room around it is no picture); the rest of a browser's click count stays on the same spot and leaves it. */
    clickAt(event: MouseEvent): void {
      if (event.detail > 1 || performance.now() - undoneAt < TAP_CLICK_MS) {
        return;
      }
      before = undefined;
      if (!env.zoom.zoomed.value && !onButton(event)) {
        const was = env.current();
        if (setFrom(event, true)) {
          before = was;
        }
      }
    },
    /** A double click or a double tap is for the zoom, not the border: puts it back where it stood before the first click. */
    undoClick(): void {
      undoneAt = performance.now();
      if (before !== undefined) {
        env.split(before);
      }
      before = undefined;
    },
  };
}
