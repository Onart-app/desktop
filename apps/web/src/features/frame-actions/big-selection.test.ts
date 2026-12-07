import { MAX_FRAMES_PER_CALL } from '@onart/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { recordAct, useActStore } from '../../shared/lib/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { refusal } from '../../testing/fake-refusal.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { useApiActions } from './api-actions.ts';
import { trashPartialText } from './frame-refusal.ts';
import { useMoveFrames } from './use-move.ts';
import { usePurgeFrames } from './use-purge.ts';

import type { MountedHooks } from '../../testing/hook-app.ts';
import type { ProjectId } from '@onart/contracts';

const OTHER = 'prj_0000000099' as ProjectId;

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

/** More frames than one studio call takes, every act of the group mounted over them. */
function build(trashed = false) {
  const gallery = makeFakeGallery();
  const home = (gallery.studio.projects[0]?.id ?? '') as ProjectId;
  gallery.frames = Array.from({ length: MAX_FRAMES_PER_CALL + 1 }, () =>
    fakeFrame({ projectId: home, ...(trashed ? { status: 'trashed' as const } : {}) }),
  );
  const mounted = mountHooks(gallery.studio.client, () => ({
    api: useApiActions(
      () => undefined,
      undefined,
      () => false,
    ),
    move: useMoveFrames(),
    purge: usePurgeFrames(),
  }));
  opened.push(mounted);
  return { gallery, home, ids: gallery.frames.map((frame) => frame.id), hooks: mounted.api };
}

const sizes = (calls: readonly { length: number }[]): number[] => calls.map((call) => call.length);
const SPLIT = [MAX_FRAMES_PER_CALL, 1];

describe('a selection of more frames than one call takes (the contract caps a call)', () => {
  it('sends trash, vote, favourite and move in calls of at most the cap', async () => {
    const { gallery, home, ids, hooks } = build();
    await hooks.api.trash(ids);
    expect(sizes(gallery.calls.trash)).toEqual(SPLIT);
    await hooks.api.like(ids);
    expect(sizes(gallery.calls.vote.map((call) => call.ids))).toEqual(SPLIT);
    await hooks.api.favorite(ids);
    expect(sizes(gallery.calls.favorite.map((call) => call.ids))).toEqual(SPLIT);
    await hooks.move(
      ids.map((id) => ({ id, from: home })),
      OTHER,
    );
    expect(sizes(gallery.calls.move.map((call) => call.ids))).toEqual(SPLIT);
  });

  it('offers the undo of the calls that went when a later call is refused', async () => {
    const { gallery, ids, hooks } = build();
    const frames = gallery.studio.client.frames;
    const first = frames.trash.bind(frames);
    vi.spyOn(frames, 'trash')
      .mockImplementationOnce(first)
      .mockRejectedValueOnce(refusal({ code: 'CONFLICT', reason: 'in-use' }));
    await hooks.api.trash(ids);
    expect(toasts.map((toast) => toast.text)).toEqual([
      trashPartialText(MAX_FRAMES_PER_CALL, ids.length),
    ]);
  });

  it('sends restore and purge of trashed frames in calls of at most the cap', async () => {
    const { gallery, ids, hooks } = build(true);
    await hooks.api.restore(ids);
    expect(sizes(gallery.calls.restore)).toEqual(SPLIT);
    await hooks.purge({ ids });
    expect(sizes(gallery.calls.purge.map((call) => ('ids' in call ? call.ids : [])))).toEqual(
      SPLIT,
    );
  });

  it('kills the history rows of the frames a purge removed before a later call failed, and no other', async () => {
    const { gallery, ids, hooks } = build(true);
    const frames = gallery.studio.client.frames;
    const first = frames.purge.bind(frames);
    vi.spyOn(frames, 'purge')
      .mockImplementationOnce(first)
      .mockRejectedValueOnce(refusal({ code: 'CONFLICT', reason: 'in-use' }));
    // the first call takes the first frames, the call that fails the last one
    const act = (frames: readonly string[]): string =>
      recordAct({ label: 'Кадр', undo: () => undefined, redo: () => undefined, frames });
    const [removedRow, keptRow] = [act(ids.slice(0, 1)), act(ids.slice(-1))];
    await hooks.purge({ ids });
    const stateOf = (row: string): string | undefined =>
      useActStore().rows.find((one) => one.id === row)?.state;
    expect(stateOf(removedRow)).toBe('dead');
    expect(stateOf(keptRow)).toBe('done');
  });
});
