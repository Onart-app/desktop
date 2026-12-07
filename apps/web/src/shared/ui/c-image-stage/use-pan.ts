import { onScopeDispose, ref } from 'vue';

import { trackPress } from '../../lib/index.ts';

import type { Press } from '../../lib/index.ts';
import type { Point } from './zoom.ts';
import type { Ref } from 'vue';

/** What a pan drag reports to the zoom. */
export interface PanEnv {
  /** The drag really started (a middle drag at once, a left drag past the press slop). */
  started: () => void;
  /** The pointer moved by this much since the last call, in view px. */
  by: (delta: Point) => void;
  /** The drag is over, also when it never started; `cancelled`: Esc or a right click asked for the picture to go back where it was. */
  ended: (cancelled: boolean) => void;
}

/** The drag that pans the picture. */
export interface Pan {
  /** A drag moves the picture right now (cursor `grabbing`). */
  dragging: Readonly<Ref<boolean>>;
  /** Follows the pointer from `event` on, on the window, until it is released: `immediate` starts at once (the middle button). */
  start: (event: PointerEvent, immediate: boolean) => void;
}

/**
 * The pointer drag of the preview's zoom: a `trackPress` from the press until the release, so the drag goes on outside the view and
 * ends on the browser's cancel, a lost capture or the window's blur (`cancelled` false), and on Esc or a right click (`cancelled` true,
 * the picture goes back). A move with no button held also ends it (the release went to another window). It ends with its scope.
 */
export function usePan(env: PanEnv): Pan {
  const dragging = ref(false);
  let press: Press | undefined;

  function start(event: PointerEvent, immediate: boolean): void {
    press?.cancel();
    let last: Point = { x: event.clientX, y: event.clientY };
    let began = false;
    const begin = (): void => {
      if (!began) {
        began = true;
        dragging.value = true;
        env.started();
      }
    };
    press = trackPress(event, {
      immediate,
      onMove: (next) => {
        if (next.buttons === 0) {
          // the release went to another window (Alt+Tab mid-drag): no pointerup will come
          press?.cancel();
          return;
        }
        begin();
        env.by({ x: next.clientX - last.x, y: next.clientY - last.y });
        last = { x: next.clientX, y: next.clientY };
      },
      onEnd: ({ how }) => {
        press = undefined;
        dragging.value = false;
        env.ended(how === 'esc' || how === 'right');
      },
    });
    if (immediate) {
      begin();
    }
  }

  onScopeDispose(() => press?.cancel());
  return { dragging, start };
}
