import { computed, ref, watch } from 'vue';

import type { FrameId } from '@onart/contracts';

/** What the references' trail reads of the preview and asks of it. */
export interface RefViewerSource {
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The viewer is asked to show `id`. */
  open: (id: FrameId) => void;
  /** The viewer is asked to close. */
  close: () => void;
}

/**
 * A reference opens as a frame, in the full viewer, with its panel and its own history: the trail of how the picture came out stays
 * unbroken because «Назад» (and Esc) return to the frame the reference was picked on, one step per press, and only then leave the viewer.
 * The trail is the frames left behind; any other way of changing the frame (a neighbour, the gallery) or closing the viewer drops it.
 * `returns` says whether a press now returns along the trail («Назад»), or closes the viewer (✗ «Закрити»).
 */
export function useRefViewer({ frameId, open, close }: RefViewerSource) {
  const trail = ref<FrameId[]>([]);
  // the frame the trail itself asked for: arriving on it keeps the trail
  let expected: FrameId | null = null;

  watch(frameId, (now) => {
    if (now !== expected) {
      trail.value = [];
    }
    expected = null;
  });

  /** A click on a reference: the picked frame opens, and the frame it was picked on is the way back. */
  function showRefs(ids: FrameId[], index: number): void {
    const target = ids[index];
    const here = frameId();
    if (target === undefined || here === null) {
      return;
    }
    trail.value = [...trail.value, here];
    expected = target;
    open(target);
  }

  /** «Назад»: the frame the last reference was picked on, else the viewer is left. */
  function leave(): void {
    const back = trail.value.at(-1);
    if (back === undefined) {
      close();
      return;
    }
    trail.value = trail.value.slice(0, -1);
    expected = back;
    open(back);
  }

  /** The viewer stands on a reference opened from another frame: a press of the leave control returns to that frame, else it closes the viewer. */
  const returns = computed(() => trail.value.length > 0);

  return { showRefs, leave, returns };
}
