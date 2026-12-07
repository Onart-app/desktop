import { describe, expect, it } from 'vitest';

import { fakeFrame, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { fakeImported } from '../../testing/fake-import.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useDetailBlock, useDetailSupport } from './use-detail-support.ts';

import type { Frame } from '@onart/contracts';

/** What `useDetailSupport` settles on for `frame`, with `panelModel` in the panel; `stub` is the one model of the fake that can refine. */
async function supportOf(frame: Frame, panelModel?: string): Promise<boolean> {
  const gallery = makeFakeGallery();
  gallery.frames = [frame];
  const mounted = mountHooks(gallery.studio.client, () => ({
    can: useDetailSupport(
      () => [frame.id],
      () => panelModel,
    ),
  }));
  // the models and the frame are in the cache once both queries ended: only then the answer is final
  await until(() => {
    expect(mounted.queryClient.isFetching()).toBe(0);
    expect(mounted.queryClient.getQueryCache().getAll().length).toBeGreaterThan(1);
  });
  const answer = mounted.api.can.value;
  mounted.unmount();
  return answer;
}

describe('useDetailSupport', () => {
  it('judges a picture from outside by the panel’s model, a generated frame by its own', async () => {
    expect(await supportOf(fakeImported(), 'stub')).toBe(true);
    expect(await supportOf(fakeImported(), 'nope')).toBe(false);
    expect(await supportOf(fakeImported())).toBe(false);
    expect(await supportOf(fakeImported({ mode: 'cutout', upload: undefined }), 'stub')).toBe(
      false,
    );
    expect(await supportOf(fakeFrame(), 'nope')).toBe(true);
  });
});

describe('useDetailBlock', () => {
  /** What stops «Деталізувати» of `frame` with `panelPrompt` in the panel, or null. */
  async function blockOf(frame: Frame, panelPrompt: string): Promise<string | null> {
    const gallery = makeFakeGallery();
    gallery.frames = [frame];
    const mounted = mountHooks(gallery.studio.client, () => ({
      block: useDetailBlock(
        () => [frame.id],
        () => 'stub',
        () => panelPrompt,
      ),
    }));
    await until(() => {
      expect(mounted.queryClient.isFetching()).toBe(0);
      expect(mounted.queryClient.getQueryCache().getAll().length).toBeGreaterThan(1);
    });
    const answer = mounted.api.block.value;
    mounted.unmount();
    return answer;
  }

  it('stops a picture from outside while the panel has no prompt to detail it with, never a generated frame', async () => {
    expect(await blockOf(fakeImported(), '  ')).toBe('no-prompt');
    expect(await blockOf(fakeImported(), 'a cat')).toBeNull();
    expect(await blockOf(fakeFrame(), '')).toBeNull();
  });
});
