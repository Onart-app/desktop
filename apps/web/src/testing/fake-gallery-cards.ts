import { cardIdOf, isMainFrame } from '@onart/contracts';

import type { FakeGallery } from './fake-gallery.ts';
import type { Frame } from '@onart/contracts';

/** A frame's `main` flag as the studio reads it: absent for a main, `false` for a version. */
const withMain = (frame: Frame, main: boolean): Frame => {
  const next = { ...frame };
  if (main) {
    delete next.main;
  } else {
    next.main = false;
  }
  return next;
};

const asked = new WeakMap<FakeGallery, string[]>();

/** The ids `frames.versions` was asked for on `gallery`, in order (the viewer, the hover card's steps). */
export function versionsAsked(gallery: FakeGallery): string[] {
  const list = asked.get(gallery) ?? [];
  asked.set(gallery, list);
  return list;
}

/**
 * `frames.versions` and `frames.setMain` over the gallery's frames: a frame is a version of the card its `cardId` names
 * (its own id when it names none). `versions` answers the card's frames in the order they stand; `setMain` makes an active
 * version the main, the old main a version, and sends `frame.mainChanged` as the studio does. Marks stay where the test put them.
 */
export function cardsApi(gallery: FakeGallery, send: (type: string, data: unknown) => void) {
  const need = (id: string): Frame => {
    const found = gallery.frames.find((frame) => frame.id === id);
    if (found === undefined) {
      throw new Error('no such frame');
    }
    return found;
  };
  return {
    versions: (input: { id: string }) => {
      versionsAsked(gallery).push(input.id);
      const cardId = cardIdOf(need(input.id));
      const items = gallery.frames.filter((frame) => cardIdOf(frame) === cardId);
      return Promise.resolve(structuredClone({ cardId, items: items.toReversed() }));
    },
    setMain: (input: { id: string }) => {
      const chosen = need(input.id);
      const cardId = cardIdOf(chosen);
      const previous = gallery.frames.find(
        (frame) => cardIdOf(frame) === cardId && isMainFrame(frame),
      );
      if (previous?.id !== chosen.id) {
        gallery.frames = gallery.frames.map((frame) =>
          cardIdOf(frame) === cardId ? withMain(frame, frame.id === chosen.id) : frame,
        );
        send('frame.mainChanged', {
          cardId,
          projectId: chosen.projectId,
          main: need(chosen.id),
          previousId: previous?.id ?? chosen.id,
        });
      }
      return Promise.resolve(structuredClone(need(chosen.id)));
    },
  };
}
