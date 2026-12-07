import { computed, readonly } from 'vue';

import { carryView } from './pointer-drag.ts';

import type { Ref } from 'vue';

const count = computed(() => carryView.value?.count ?? 0);
const at = computed(() => ({ x: carryView.value?.x ?? 0, y: carryView.value?.y ?? 0 }));
const shown = computed(() => carryView.value !== null);

/**
 * The state of the drag badge: where the pointer is and how many frames it carries, read from the pointer carry
 * (`pointer-drag.ts`) — in the Electron shell too, since the carry is the page's own. It shows from the moment
 * the pointer has moved past the carry's slop and ends with the carry (a drop, Esc, a cancel, the hand-over to the shell's
 * OS drag, whose icon takes over from there); it never shows for files from Explorer, whose OS drag keeps its own image.
 * It listens to nothing itself, so it cannot stay stuck.
 */
export function useDragBadge(): {
  /** Frames carried (the badge shows a count above one). */
  count: Readonly<Ref<number>>;
  /** The pointer's tip, in viewport pixels. */
  at: Readonly<Ref<{ x: number; y: number }>>;
  /** Whether the badge is drawn right now. */
  shown: Readonly<Ref<boolean>>;
} {
  return { count: readonly(count), at: readonly(at), shown };
}
