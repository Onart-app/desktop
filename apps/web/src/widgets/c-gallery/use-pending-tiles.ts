import { w } from '../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { cancelJobWord, skipJobWord, useFrameStore } from '../../entities/frame/index.ts';
import { useQueueActions } from '../../features/queue-actions/index.ts';
import { shortcutKeys } from '../../shared/lib/index.ts';
import { pendingKeyOf } from './keys.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';
import type { useGalleryData } from './gallery-data.ts';
import type { GallerySection, PendingEntry } from './sections.ts';
import type { Ref } from 'vue';

/** What `usePendingTiles` needs from the gallery. */
export interface PendingTilesDeps {
  data: ReturnType<typeof useGalleryData>;
  /** The window is a phone's: the menu is a sheet with no keycaps. */
  phone: Readonly<Ref<boolean>>;
  /** No pointer hovers: the menu lights no row, whoever asked. */
  touch: Readonly<Ref<boolean>>;
}

/**
 * The stack as it stands now: its frame in front changes while the pointer rests on it, so a held entry may name a finished job.
 * The work on a card's next version stands on the card's tile (`FrameEntry.work`).
 */
function livePending(
  sections: readonly GallerySection[],
  entry: PendingEntry,
): PendingEntry | undefined {
  for (const section of sections) {
    for (const item of section.entries) {
      const stack = item.kind === 'pending' ? item : item.work;
      if (stack?.key === entry.key) {
        return stack;
      }
    }
  }
  return undefined;
}

/** The rows of a waiting tile's menu: ending the frame early while it can be, the job, and the whole turn with how many frames it takes off. */
function pendingRows(turnFrames: number, phone: boolean, skip: boolean): MenuEntry[] {
  return [
    ...(skip ? [{ value: 'skip-job', label: skipJobWord(), icon: 'play' as const }] : []),
    {
      value: 'cancel-job',
      label: cancelJobWord(),
      icon: 'close',
      danger: true,
      ...(phone ? {} : { kbd: shortcutKeys('queue.cancel-job') }),
    },
    {
      value: 'cancel-turn',
      label: w().web.widgets.cGallery.cancelRequest(turnFrames),
      icon: 'queue',
      danger: true,
      ...(phone ? {} : { kbd: shortcutKeys('queue.cancel-turn') }),
    },
  ];
}

/**
 * The tiles of jobs that wait or run: take the job off the queue or its whole turn — the × on the tile, its menu, and Del /
 * Shift+Del while the pointer rests on it. Call it in `setup`.
 */
export function usePendingTiles({ data, phone, touch }: PendingTilesDeps) {
  const store = useFrameStore();
  const queue = useQueueActions();
  const hovered = ref<PendingEntry | null>(null);
  const menuOpen = ref(false);
  const menuPoint = ref({ x: 0, y: 0 });
  const menuByTouch = ref(false);
  const menuEntry = ref<PendingEntry | null>(null);
  const live = (entry: PendingEntry): PendingEntry | undefined =>
    livePending(data.sections.value, entry);

  /** How many frames «Зняти запит» takes off: the one in front and those behind it, so a thumb sees the wider action's reach. */
  const turnFrames = computed(() => {
    const held = menuEntry.value;
    return held === null ? 1 : (live(held) ?? held).more + 1;
  });
  const menuEntries = computed(() => {
    const held = menuEntry.value;
    return pendingRows(turnFrames.value, phone.value, held !== null && (live(held) ?? held).skip);
  });

  /** Finishes the frame of `held` from the steps done so far, when it still can be (the window moves while the menu is open). */
  function skip(held: PendingEntry): void {
    const entry = live(held);
    if (entry?.skip === true) {
      void queue.skipJob(entry.id);
    }
  }

  /** Takes the job of `held` off the queue, or with `wholeTurn` its turn. */
  function cancel(held: PendingEntry, wholeTurn: boolean): void {
    const entry = live(held);
    if (entry !== undefined) {
      void (wholeTurn ? queue.cancelTurn(entry.turnId) : queue.cancelJob(entry.id));
    }
  }

  function onHover(entry: PendingEntry, over: boolean): void {
    if (over) {
      hovered.value = entry;
    } else if (hovered.value?.key === entry.key) {
      hovered.value = null;
    }
  }

  function onMenu(entry: PendingEntry, point: { x: number; y: number }, byTouch: boolean): void {
    menuEntry.value = entry;
    menuPoint.value = point;
    menuByTouch.value = byTouch || touch.value;
    menuOpen.value = true;
  }

  function onMenuAction(value: string): void {
    if (menuEntry.value === null) {
      return;
    }
    if (value === 'skip-job') {
      skip(menuEntry.value);
    } else {
      cancel(menuEntry.value, value === 'cancel-turn');
    }
  }

  /** Del cancels the pending tile under the pointer, Shift+Del its whole turn; true when the key was taken. */
  function key(event: KeyboardEvent): boolean {
    const entry = hovered.value;
    const wanted = pendingKeyOf(event);
    // frames are selected: Del is theirs, as for every hover key
    const drawn = entry !== null && store.selected.length === 0 && live(entry) !== undefined;
    if (!drawn || wanted === null) {
      return false;
    }
    event.preventDefault();
    cancel(entry, wanted === 'turn');
    return true;
  }

  return {
    menuOpen,
    menuPoint,
    menuByTouch,
    menuEntries,
    cancel,
    skip,
    onHover,
    onMenu,
    onMenuAction,
    key,
  };
}
