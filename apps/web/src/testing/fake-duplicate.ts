import { fakeId } from './fake-ids.ts';
import { refuseOnce } from './fake-refusal.ts';

import type { FakeGallery } from './fake-gallery.ts';
import type { Frame } from '@onart/contracts';

/** Where the copies' ids start counting: far above the `serial` of `fakeFrame`, so a copy never takes a fixture's id. */
const COPY_ID_BASE = 5_000_000;

/**
 * `frames.duplicate` over the gallery's frames, as the studio answers it: every active frame of `ids` (a repeated one once) gets a copy
 * right after it in `frames` with a new id, the time now, no marks (vote, star, comment) and a card of its own, `frame.created` per copy and one
 * `frames.reordered` per project. The call is recorded in `calls.duplicate`; `duplicateRefusal` makes it refuse once with that typed
 * `CONFLICT` reason (`unreachable`, `unreadable`, `moving`), changing nothing.
 */
export function duplicateApi(gallery: FakeGallery, send: (type: string, data: unknown) => void) {
  let made = 0;
  return {
    duplicate: (input: { ids: string[] }) => {
      gallery.calls.duplicate.push(input.ids);
      const refused = refuseOnce(gallery, 'duplicateRefusal');
      if (refused !== null) {
        return refused;
      }
      const copies: Frame[] = [];
      for (const id of new Set(input.ids)) {
        const index = gallery.frames.findIndex((frame) => frame.id === id);
        const original = gallery.frames[index];
        if (original === undefined) {
          return Promise.reject(new Error('no such frame'));
        }
        made += 1;
        const copy: Frame = {
          ...original,
          id: fakeId('frm', COPY_ID_BASE + made) as Frame['id'],
          createdAt: new Date().toISOString(),
          vote: undefined,
          favorite: false,
          comment: null,
          // a card of its own, as the studio makes it: a copy of a version is no version of that card
          cardId: undefined,
          main: undefined,
        };
        gallery.frames.splice(index + 1, 0, copy);
        copies.push(copy);
      }
      for (const copy of copies) {
        send('frame.created', copy);
      }
      for (const projectId of new Set(copies.map((copy) => copy.projectId))) {
        send('frames.reordered', { projectId });
      }
      return Promise.resolve(structuredClone({ items: copies }));
    },
  };
}
