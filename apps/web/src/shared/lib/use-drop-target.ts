import { ref, watch } from 'vue';

import { readFrameDrag } from './frame-drag.ts';
import { registerDropTarget } from './pointer-drag.ts';

import type { FrameId } from '@onart/contracts';
import type { Ref } from 'vue';

/** What `useDropTarget` asks of its owner. */
interface DropTargetOptions {
  /** Frames were released onto the element. */
  onFrames: (ids: FrameId[]) => void;
  /** Whether the element takes frames right now (default: always); a target that turns off is taken away. */
  enabled?: () => boolean;
}

/**
 * Makes the element `el` points to a place that takes frames: carried by the pointer (`registerDropTarget`) or
 * handed back by the shell's OS drag, which arrives as `dragover` / `drop` (`readFrameDrag`). Returns whether carried frames are
 * over it, for the owner to light it. `el` is read after the render (an element a `v-if` makes may come later); the target goes
 * with the element, with `enabled` turning false and with the owner. Call it in `setup`.
 */
export function useDropTarget(
  el: () => Element | null | undefined,
  options: DropTargetOptions,
): Readonly<Ref<boolean>> {
  const over = ref(false);

  watch(
    [el, () => options.enabled?.() ?? true],
    ([element, enabled], _before, onCleanup) => {
      if (!(element instanceof HTMLElement) || !enabled) {
        return;
      }
      const stop = registerDropTarget(element, {
        accepts: ['frame'],
        onFrames: (ids) => {
          options.onFrames(ids);
        },
        onOver: (value) => {
          over.value = value;
        },
      });
      const onDragOver = (event: DragEvent): void => {
        if (readFrameDrag().length === 0) {
          return;
        }
        event.preventDefault();
        if (event.dataTransfer !== null) {
          event.dataTransfer.dropEffect = 'copy';
        }
      };
      const onDrop = (event: DragEvent): void => {
        const ids = readFrameDrag();
        if (ids.length > 0) {
          event.preventDefault();
          options.onFrames(ids);
        }
      };
      element.addEventListener('dragover', onDragOver);
      element.addEventListener('drop', onDrop);
      onCleanup(() => {
        stop();
        element.removeEventListener('dragover', onDragOver);
        element.removeEventListener('drop', onDrop);
        over.value = false;
      });
    },
    { flush: 'post' },
  );

  return over;
}
