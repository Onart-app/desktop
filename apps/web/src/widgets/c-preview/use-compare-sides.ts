import { computed, ref } from 'vue';

import { compareSideEntries } from './preview-menu.ts';

import type { FrameHold } from '../../features/frame-actions/index.ts';
import type { MenuEntry } from '../../shared/ui/index.ts';
import type { Frame, FrameId, Vote } from '@onart/contracts';
import type { ComputedRef } from 'vue';

/** A side of a comparison: A the open frame, B the second one. */
export type CompareSide = 'a' | 'b';

/** What a side's group of buttons asks for its frame. */
export type SideAct = 'like' | 'dislike' | 'favorite' | 'trash';

/** What the sides of a comparison read of the viewer and what they ask of it. */
export interface SidesSource {
  /** A, the open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** B, the second frame of a comparison; null: the plain viewer. */
  againstId: () => FrameId | null;
  /** The open frame's marks, for A's side menu. */
  marks: () => { vote: Vote | undefined; favorite: boolean };
  /** What holds a side's frame now (`useFrameHolds`): the trash is left out of its menu. Default none. */
  holdOf?: (id: FrameId) => FrameHold | null;
  /** The viewer is asked to show `id` alone: the comparison ends. */
  alone: (id: FrameId) => void;
  /** The gallery's own action on frames, run on a side; false when it did nothing. */
  run: (action: SideAct, ids: FrameId[]) => boolean;
}

/**
 * How a comparison ends: each side's own buttons (`actOnSide`), the keys `1` and `2` (`openSide`) and the right-click menu of a side
 * (`sideMenuEntries`, `openSideMenu`, `pickFromSideMenu`). A vote or the star leaves the comparison as it is; the trash ends it with
 * the other side shown alone; showing a side alone is no act: it selects nothing and trashes nothing.
 */
export function useCompareSides({
  source,
  comparing,
  againstFrame,
}: {
  source: SidesSource;
  comparing: ComputedRef<boolean>;
  againstFrame: ComputedRef<Frame | undefined>;
}) {
  const idOf = (side: CompareSide): FrameId | null =>
    side === 'a' ? source.frameId() : source.againstId();

  /** What a side's button asks, through the gallery's own action on that frame. */
  function actOnSide(side: CompareSide, act: SideAct): void {
    const id = idOf(side);
    const other = idOf(side === 'a' ? 'b' : 'a');
    if (id !== null && other !== null && source.run(act, [id]) && act === 'trash') {
      source.alone(other);
    }
  }

  /** Shows one side of the comparison alone, with no act. */
  function openSide(side: CompareSide): void {
    const id = idOf(side);
    if (comparing.value && id !== null) {
      source.alone(id);
    }
  }

  // the side a right click was on: its menu acts on that side's frame
  const menuSide = ref<CompareSide | null>(null);

  /** The menu of a right click on a side (none outside a comparison): that frame's strip and «Відкрити». */
  const sideMenuEntries = computed<MenuEntry[] | null>(() => {
    const side = menuSide.value;
    if (!comparing.value || side === null) {
      return null;
    }
    const marks = side === 'a' ? source.marks() : againstFrame.value;
    const id = idOf(side);
    const held = id === null ? null : (source.holdOf?.(id) ?? null);
    return compareSideEntries(marks?.vote, marks?.favorite === true, held);
  });

  /** A right click on `side` picks the menu that follows; null, or outside a comparison, it is the open frame's own menu. */
  function openSideMenu(side: CompareSide | null): void {
    menuSide.value = comparing.value ? side : null;
  }

  /** A pick in that menu: «Відкрити» shows the side alone, a button acts on its frame. False when the menu is not a side's. */
  function pickFromSideMenu(value: string): boolean {
    const side = menuSide.value;
    if (!comparing.value || side === null) {
      return false;
    }
    if (value === 'open') {
      openSide(side);
    } else if (
      value === 'like' ||
      value === 'dislike' ||
      value === 'favorite' ||
      value === 'trash'
    ) {
      actOnSide(side, value);
    }
    return true;
  }

  return { actOnSide, openSide, sideMenuEntries, openSideMenu, pickFromSideMenu };
}
