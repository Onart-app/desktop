import { blockPlaced, placementOf } from '@onart/contracts';

import { refuseOnce } from './fake-refusal.ts';

import type { FakeGallery } from './fake-gallery.ts';
import type { Frame, FramesArrangeInput, FramesOrderInput } from '@onart/contracts';

/** What `changeFrames` of the fake gallery does: applies a change to the frames of `ids`, sends `frame.updated`, answers them. */
type Change = (ids: string[], apply: (frame: Frame) => Frame) => { items: Frame[] };

/** `frames.restore` (with its project) and `frames.move` over the gallery's frames. */
export function relocateApi(gallery: FakeGallery, change: Change) {
  const into = (projectId: string | undefined) => (frame: Frame) =>
    projectId === undefined ? frame : { ...frame, projectId: projectId as Frame['projectId'] };
  return {
    restore: (input: { ids: string[]; projectId?: string }) => {
      gallery.calls.restore.push(input.ids);
      gallery.calls.restoreInto.push(input);
      return Promise.resolve(
        change(input.ids, (frame) => into(input.projectId)({ ...frame, status: 'active' })),
      );
    },
    move: (input: { ids: string[]; projectId: string }) => {
      gallery.calls.move.push(input);
      return (
        refuseOnce(gallery, 'moveRefusal') ??
        Promise.resolve(
          change(input.ids, (frame) =>
            frame.status === 'active' ? into(input.projectId)(frame) : frame,
          ),
        )
      );
    },
  };
}

/** `frames` (newest first) with the `input.frameIds` block put first, last or next to an anchor, the block keeping the order it has (`frames.order`). */
function orderedFrames(frames: readonly Frame[], input: FramesOrderInput): Frame[] {
  return blockPlaced(
    frames,
    (frame) => input.frameIds.includes(frame.id),
    placementOf(input),
    (frame) => frame.id,
  );
}

/**
 * `frames.order` over the gallery's frames: records the call in `calls.order`, puts the frames there in `frames` and
 * sends `frames.reordered` with the project of the first of them, as the studio does.
 */
export function orderApi(gallery: FakeGallery, send: (type: string, data: unknown) => void) {
  return {
    order: (input: FramesOrderInput) => {
      gallery.calls.order.push(input);
      gallery.frames = orderedFrames(gallery.frames, input);
      const moved = gallery.frames.filter((frame) => input.frameIds.includes(frame.id));
      send('frames.reordered', { projectId: moved[0]?.projectId });
      return Promise.resolve(structuredClone({ items: moved }));
    },
  };
}

/**
 * `frames.arrange`: records the call in `arranged.calls`, answers `arranged.was` for the time order (what `{ order }` then
 * undoes) and sends `frames.reordered`; the fake does not move its frames.
 */
export function arrangeApi(gallery: FakeGallery, send: (type: string, data: unknown) => void) {
  return {
    arrange: (input: FramesArrangeInput) => {
      gallery.arranged.calls.push(input);
      const was = 'by' in input ? [...gallery.arranged.was] : [...input.order];
      send('frames.reordered', { projectId: input.projectId });
      return Promise.resolve({ was });
    },
  };
}
