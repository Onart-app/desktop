import { fakeId } from './fake-ids.ts';

import type { FakeGallery } from './fake-gallery.ts';
import type { Frame, FramesCropInput, FramesCropResult, JobId } from '@onart/contracts';

/** Where the cuts' ids start counting: far above the `serial` of `fakeFrame` and the copies', so a cut never takes another's id. */
const CUT_ID_BASE = 6_000_000;

/**
 * `frames.crop` over the gallery's frames, as the studio answers it: the child stands right after its source in `frames` with a new id,
 * `mode: 'crop'`, the source as its `parentId`, the rectangle's size, no marks and a card of its own; `frame.created` and `frames.reordered`
 * follow. The call is recorded in `calls.crop`; a rectangle that passes the picture's edges is a queued job, as the studio answers a margin.
 */
export function cropApi(gallery: FakeGallery, send: (type: string, data: unknown) => void) {
  let made = 0;
  return {
    crop: (input: FramesCropInput) => {
      gallery.calls.crop.push({ id: input.id, rect: input.rect });
      const index = gallery.frames.findIndex((frame) => frame.id === input.id);
      const source = gallery.frames[index];
      const { left, top, width, height } = input.rect;
      if (source === undefined) {
        return Promise.reject(new Error('no such frame'));
      }
      if (left < 0 || top < 0 || left + width > source.width || top + height > source.height) {
        return Promise.resolve<FramesCropResult>({
          kind: 'job',
          jobId: fakeId('job', CUT_ID_BASE) as JobId,
          size: { width, height },
          scaled: false,
        });
      }
      made += 1;
      const child: Frame = {
        ...source,
        id: fakeId('frm', CUT_ID_BASE + made) as Frame['id'],
        mode: 'crop',
        parentId: source.id,
        width,
        height,
        createdAt: new Date().toISOString(),
        vote: undefined,
        favorite: false,
        comment: null,
        cardId: undefined,
        main: undefined,
      };
      gallery.frames.splice(index + 1, 0, child);
      send('frame.created', child);
      send('frames.reordered', { projectId: child.projectId });
      return Promise.resolve<FramesCropResult>({ kind: 'frame', frame: structuredClone(child) });
    },
  };
}
