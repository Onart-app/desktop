import { watch } from 'vue';

import { neighbourVersion } from './preview-history.ts';

import type { useCardVersions } from '../../entities/frame/index.ts';
import type { FrameId } from '@onart/contracts';

/** What the card's history is told of the viewer. */
export interface CardFollowSource {
  /** The open frame's card (`useCardVersions`). */
  card: ReturnType<typeof useCardVersions>;
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** Two frames are compared, or the open frame is in the trash: the viewer does not follow a main. */
  still: () => boolean;
  /** The viewer is asked to show `id`. */
  open: (id: FrameId) => void;
}

/**
 * The open card's history in the viewer: the viewer follows the card's main, Shift+← / → move the main along its live versions and a
 * version of the history is pressed. A main that changes while the viewer is open (a version was pressed or stepped to, an edit
 * finished and took main, a version the open one replaced was deleted) is followed, so the picture, the prompt and the parameters
 * are the main's. Not on the first answer, nor when the viewer steps to another card or the open frame left this one, nor in a comparison or the trash.
 */
export function useCardFollow({ card, frameId, still, open }: CardFollowSource) {
  watch(
    () => [card.cardId.value, card.main.value?.id] as const,
    ([cardId, mainId], [beforeCard, beforeMain]) => {
      if (
        cardId !== undefined &&
        cardId === beforeCard &&
        mainId !== undefined &&
        beforeMain !== undefined &&
        mainId !== beforeMain &&
        mainId !== frameId() &&
        frameId() !== null &&
        // a frame that left the card («Відокремити») is no row of it any more: the viewer stays on it
        card.items.value.some((row) => row.id === frameId()) &&
        !still()
      ) {
        open(mainId);
      }
    },
  );

  /** Shift+← / →: the card's main moves along its live versions; the viewer follows (the watch above). */
  function stepVersion(direction: -1 | 1): void {
    const target = neighbourVersion(card.items.value, direction);
    if (target !== undefined) {
      void card.makeMain(target);
    }
  }

  /** Shows a base or a version the history gave: a version of this card that is not main becomes main (the viewer follows), else the frame opens. */
  function openLinked(id: FrameId): void {
    const row = card.items.value.find((item) => item.id === id);
    if (row?.status === 'active' && row.main === false) {
      void card.makeMain(id);
    } else {
      open(id);
    }
  }

  return { stepVersion, openLinked };
}
