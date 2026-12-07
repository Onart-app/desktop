import { describe, expect, it } from 'vitest';

import { fakeFrame, fakeJob, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useFrameHold } from './use-frame-hold.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { FrameId } from '@onart/contracts';

/** What `useFrameHold` settles on for `ids`, over a studio whose active jobs read `read` and whose gallery is or is not moving. */
async function holdOf(
  ids: readonly FrameId[],
  { read, moving }: { read: readonly FrameId[]; moving: boolean },
) {
  const base = makeFakeGallery().studio.client as unknown as Record<string, object>;
  const client = {
    ...base,
    jobs: { ...base.jobs, list: () => Promise.resolve([fakeJob({ reads: [...read] })]) },
    gallery: {
      ...base.gallery,
      status: () =>
        Promise.resolve(moving ? { state: 'moving', from: 'a', to: 'b' } : { state: 'idle' }),
    },
  } as unknown as StudioClient;
  const mounted = mountHooks(client, () => ({ hold: useFrameHold(ids) }));
  await until(() => {
    expect(mounted.queryClient.isFetching()).toBe(0);
  });
  const answer = mounted.api.hold.value;
  mounted.unmount();
  return answer;
}

describe('useFrameHold', () => {
  const [mine, other] = [fakeFrame().id, fakeFrame().id];

  it('holds a frame a waiting or running job reads, and only that one', async () => {
    expect(await holdOf([mine], { read: [mine], moving: false })).toBe('in-use');
    expect(await holdOf([mine, other], { read: [mine], moving: false })).toBe('in-use');
    expect(await holdOf([other], { read: [mine], moving: false })).toBeNull();
  });

  it('holds every frame while the gallery moves, and says that before the job', async () => {
    expect(await holdOf([other], { read: [], moving: true })).toBe('moving');
    expect(await holdOf([mine], { read: [mine], moving: true })).toBe('moving');
  });
});
