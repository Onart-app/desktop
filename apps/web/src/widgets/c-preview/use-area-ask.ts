import { watch } from 'vue';

import type { FrameId } from '@onart/contracts';
import type { MaskRef } from '../../entities/frame/index.ts';
import type { MaskKind } from '../../shared/ui/index.ts';

/** What a request to open the mode on a frame reads of the viewer. */
export interface AreaAskSource {
  /** The open frame; null while the viewer is closed. */
  frameId: () => FrameId | null;
  /** The open frame's record, once it is in. */
  frame: () => { id: FrameId } | undefined;
  /** Asks the page to show a frame. */
  open: (id: FrameId) => void;
}

/**
 * The area mode asked for a frame by someone else (the gallery's rows and key, the panel's right click on its edit toggle; a row may name the
 * kind of area the brush paints): `ask` opens the mode through `begin` once the viewer shows that frame with its record in, at once when it does already, and drops the request if
 * the viewer goes to another frame first. `reset` runs when the open frame changes or the viewer closes, before a waiting request opens.
 * One watcher does both: two ran in no fixed order when the frame was already cached (its record arrives in the same flush as the id), and
 * the reset undid the mode that had just begun.
 */
export function useAreaAsk(
  source: AreaAskSource,
  begin: (mask: MaskRef | null, kind?: MaskKind) => void,
  reset: () => void,
) {
  let wanted: { id: FrameId; mask: MaskRef | null; kind: MaskKind | undefined } | null = null;
  let shownId = source.frameId();

  /** Opens the mode when a request waits for the frame and the frame is in. */
  function settle(): void {
    if (wanted !== null && source.frame()?.id === wanted.id && source.frameId() === wanted.id) {
      const { mask, kind } = wanted;
      wanted = null;
      begin(mask, kind);
    }
  }

  watch(
    () => [source.frameId(), source.frame()?.id] as const,
    ([id]) => {
      if (id !== shownId) {
        shownId = id;
        reset();
        if (wanted !== null && wanted.id !== id) {
          wanted = null;
        }
      }
      settle();
    },
  );

  return (id: FrameId, mask: MaskRef | null, kind?: MaskKind): void => {
    wanted = { id, mask, kind };
    if (source.frameId() !== id) {
      source.open(id);
    }
    settle();
  };
}
