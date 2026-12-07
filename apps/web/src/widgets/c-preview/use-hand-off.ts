import { useFrameStore } from '../../entities/frame/index.ts';

import type { FrameIntent, MaskRef } from '../../entities/frame/index.ts';
import type { FrameActionId } from '../../features/frame-actions/index.ts';
import type { CompareSide } from './use-compare-sides.ts';
import type { FrameId, LayoutBoxes } from '@onart/contracts';

/** What the hand-offs read of the viewer and ask of it. */
export interface HandOffSource {
  /** A, the open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** B, the second frame of a comparison; null: the plain viewer. */
  againstId: () => FrameId | null;
  /** The preview gets out of the panel's way. */
  close: () => void;
  /** The gallery's own action, run on frames. */
  run: (action: FrameActionId, ids: FrameId[]) => unknown;
}

/**
 * The acts of the viewer that hand the open frame to the parameters panel as an intent (`frames.emit`): the panel answers them, and the
 * preview closes except for `ref`, which stays open for the next frame.
 */
export function useHandOff({ frameId, againstId, close, run }: HandOffSource) {
  const frames = useFrameStore();

  /** Hands the open frame (or `id`, a comparison's B) to the parameters panel as an intent, and the preview gets out of its way. */
  function handOff(intent: (id: FrameId) => FrameIntent, id: FrameId | null = frameId()): void {
    if (id !== null) {
      frames.emit(intent(id));
      close();
    }
  }

  return {
    /** «Промт у поле»: the parameters panel takes the prompt. */
    prompt: (): void => {
      handOff((id) => ({ kind: 'prompt', id }));
    },
    /** «Застосувати параметри»: the parameters panel takes every parameter of the frame. */
    params: (): void => {
      handOff((id) => ({ kind: 'params', id }));
    },
    /** A comparison column's «Застосувати параметри»: the parameters panel takes the parameters of A or of B. */
    side: (side: CompareSide): void => {
      handOff((id) => ({ kind: 'params', id }), side === 'a' ? frameId() : againstId());
    },
    /** «Згенерувати ще раз»: the parameters panel makes the frame again with a new random seed (the new tile is in the gallery). */
    variants: (): void => {
      handOff((id) => ({ kind: 'variants', ids: [id] }));
    },
    /** «Промт із зображення»: the parameters panel reads the picture into its prompt field. */
    describe: (): void => {
      handOff((id) => ({ kind: 'describe', id }));
    },
    /** «У референси»: the parameters panel adds the frame; the preview stays open for the next one. */
    ref: (): void => {
      const id = frameId();
      if (id !== null) {
        frames.emit({ kind: 'ref', ids: [id] });
      }
    },
    /** «Готово» of the area mode: the parameters panel takes the frame (`name`) with its painted area (none: null) and its boxes as the base, and the preview gets out of its way. */
    masked: (id: FrameId, mask: MaskRef | null, boxes: LayoutBoxes, name: string): void => {
      handOff(
        (open) => ({
          kind: 'masked',
          id: open,
          mask,
          ...(boxes.length === 0 ? {} : { boxes }),
          name,
        }),
        id,
      );
    },
    /** «Правити»: the parameters panel takes the frame, and the preview gets out of its way. */
    edit: (): void => {
      const id = frameId();
      if (id !== null) {
        run('edit', [id]);
        close();
      }
    },
  };
}
