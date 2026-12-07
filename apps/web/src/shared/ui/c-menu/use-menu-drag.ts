import { computed, nextTick, ref } from 'vue';

import { setDrag, trackPress, useDropHold, useEdgeScroll } from '../../lib/index.ts';
import { dragRunOf, placeOfDrop, reorderedRun } from './menu-model.ts';

import type { MenuEntry, MenuItem } from './menu-model.ts';
import type { WatchSource } from 'vue';

/** How long the rows take to glide to their new places, in ms (the token `dur(slow)`'s length). */
const GLIDE_MS = 240;

/** The row being dragged, the run it stands in as it stood at the lift, and the order the pointer has put it in. */
interface Drag {
  value: string;
  was: string[];
  order: string[];
  /** The pointer was let go: the place is held until the owner's list shows it. */
  dropped: boolean;
}

/** What `useMenuDrag` needs from the menu. */
interface MenuDragDeps {
  /** The menu's panel: the rows are measured in it and it scrolls while a row rests near its edge. */
  panel: () => HTMLElement | null;
  /** The rows of the level now shown. */
  entries: () => readonly MenuEntry[];
  /** The owner's entries as they change: the held place lets go once they follow the drop. */
  list: WatchSource;
}

/** The rows of the panel by their value. */
const rowsOf = (panel: HTMLElement): Map<string, HTMLElement> =>
  new Map(
    [...panel.querySelectorAll<HTMLElement>('[data-menu-value]')].map((row) => [
      row.dataset.menuValue ?? '',
      row,
    ]),
  );

/** Where every row's top is on the screen now (a glide in flight counts: it is where the eye sees the row). */
const topsOf = (panel: HTMLElement): Map<string, number> =>
  new Map([...rowsOf(panel)].map(([value, row]) => [value, row.getBoundingClientRect().top]));

/** The Web Animations a row may lack (a test's DOM has none). */
type Animated = Partial<Pick<HTMLElement, 'animate' | 'getAnimations'>>;

/** The glide of the rows that moved: each plays from where the eye saw it (`before`) to where it stands now. */
function glide(panel: HTMLElement, before: ReadonlyMap<string, number>): void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const row of rowsOf(panel).values()) {
    const animated: Animated = row;
    // a glide under way stops first: the row stands in its own box to be measured
    animated.getAnimations?.().forEach((one) => {
      one.cancel();
    });
    const was = before.get(row.dataset.menuValue ?? '');
    const moved = was === undefined ? 0 : was - row.getBoundingClientRect().top;
    if (moved !== 0 && !reduced) {
      animated.animate?.([{ transform: `translateY(${String(moved)}px)` }, { transform: 'none' }], {
        duration: GLIDE_MS,
        easing: 'ease',
      });
    }
  }
}

/**
 * The order the run `current.order` takes with the dragged row put where the pointer (`pointerY`, on the screen) is: the run's other rows whose
 * middle is above it come before it. The layout's own middles are read (`offsetTop`), so a glide in flight does not move them.
 */
function orderUnder(panel: HTMLElement, current: Drag, pointerY: number): string[] {
  const at = pointerY - panel.getBoundingClientRect().top + panel.scrollTop;
  const rows = rowsOf(panel);
  const others = current.order.filter((one) => one !== current.value);
  const above = others.filter((one) => {
    const row = rows.get(one);
    return row !== undefined && row.offsetTop + row.offsetHeight / 2 < at;
  }).length;
  return [...others.slice(0, above), current.value, ...others.slice(above)];
}

/** The call a drop makes (the dragged row's own `drag` with the place it landed in), or undefined when it landed where it started. */
function placeSender(
  entries: readonly MenuEntry[],
  current: Drag,
): (() => Promise<boolean>) | undefined {
  const place = placeOfDrop(current.was, current.order, current.value);
  const send = entries.find(
    (entry): entry is MenuItem =>
      typeof entry !== 'string' && 'value' in entry && entry.value === current.value,
  )?.drag;
  return place === undefined || send === undefined ? undefined : () => send(place);
}

/**
 * The drag of a menu's rows (`MenuItem.drag`): a mouse press on such a row may become a drag past the slop (the shared press, cursor, edge
 * scroll and Esc / right-click cancel), the rows of its run part with a glide as the pointer passes their middles, and letting go calls the
 * row's `drag` with the place it landed in; the place is held until the owner's list follows (or refuses). `entries` is what the menu draws
 * with the preview applied; `dragged` is the value of the row in the pointer's hand. Call it in `setup`.
 */
export function useMenuDrag(deps: MenuDragDeps) {
  const drag = ref<Drag | null>(null);
  const edgeScroll = useEdgeScroll(deps.panel);
  let pointerY = 0;

  /** The entries with the run in the order the pointer has put it in. */
  const preview = computed(() => {
    const live = deps.entries();
    return drag.value === null ? live : reorderedRun(live, drag.value.order);
  });

  const hold = useDropHold(deps.list, () => {
    drag.value = null;
  });

  /** The dragged row follows the pointer: the rows of the run part (they glide) when it passes another one's middle. */
  function follow(): void {
    const panel = deps.panel();
    const current = drag.value;
    if (panel === null || current === null || current.dropped) {
      return;
    }
    const order = orderUnder(panel, current, pointerY);
    if (order.join(' ') === current.order.join(' ')) {
      return;
    }
    const before = topsOf(panel);
    drag.value = { ...current, order };
    void nextTick(() => {
      glide(panel, before);
    });
  }

  /** The press became a drag: the run is frozen at the order it had and the row hangs where it stands. */
  function lift(value: string): void {
    hold.cancel();
    const was = dragRunOf(deps.entries(), value);
    drag.value = { value, was, order: [...was], dropped: false };
    setDrag('carry');
  }

  /** A drag ended: a release sends the place; anything else puts the rows back. */
  function drop(how: 'up' | 'cancel' | 'esc' | 'right'): void {
    edgeScroll.stop();
    setDrag(null);
    const current = drag.value;
    const send = current === null ? undefined : placeSender(deps.entries(), current);
    if (current === null || how !== 'up' || send === undefined) {
      drag.value = null;
      return;
    }
    drag.value = { ...current, dropped: true };
    hold.start(send());
  }

  /** A press on a `drag` row: a mouse's left button may become a drag; a finger and the other buttons are left to the row. */
  function press(value: string, event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || event.button !== 0 || (drag.value?.dropped ?? false)) {
      return;
    }
    trackPress(event, {
      onMove: (next) => {
        if (drag.value?.value !== value) {
          lift(value);
        }
        pointerY = next.clientY;
        edgeScroll.aim(next.clientX, next.clientY);
        follow();
      },
      onEnd: ({ how, moved }) => {
        if (moved) {
          drop(how);
        }
      },
    });
  }

  return {
    /** The entries to draw: the owner's, the dragged run in the order it hangs in. */
    entries: preview,
    /** The value of the row in the pointer's hand (still shown while its place is held), or null. */
    dragged: computed(() => drag.value?.value ?? null),
    press,
    /** The panel scrolled under a still pointer: the rows under it are other ones now. */
    recheck: follow,
  };
}
