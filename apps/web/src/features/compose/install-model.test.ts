import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { makeFakeGallery } from '../../testing/fake-gallery.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { useInstallModel } from './install-model.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';
import type { ActiveDownloads } from '@onart/contracts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

const onChain = [{ catalog: 'models', target: 'qwen', role: 'diffusion', name: 'a' }];

/** `useInstallModel` over a studio whose download chain holds the model's file until the test patches it away, as an event would. */
function build(download: () => Promise<{ queued: unknown[] }>) {
  const { client } = makeFakeGallery().studio;
  const asked = vi.fn();
  const models = {
    ...client.models,
    download,
    downloads: () => {
      asked();
      return Promise.resolve({ downloads: onChain });
    },
  };
  const studio = { ...client, models } as unknown as StudioClient;
  const mounted = mountHooks(studio, () => useInstallModel());
  opened.push(mounted);
  const key = createStudioQueries(studio).models.downloads.key({ type: 'query' });
  const finish = () => {
    mounted.queryClient.setQueryData<ActiveDownloads>(key, { downloads: [] });
  };
  return { install: mounted.api, asked, finish, unmount: mounted.unmount };
}

const queuedOne = () => Promise.resolve({ queued: [{ target: 'qwen' }] });

describe('useInstallModel', () => {
  it('answers once the event cache says the model’s files have left the chain, asking the studio for the list once', async () => {
    const { install, asked, finish } = build(queuedOne);
    await flushPromises();
    asked.mockClear();
    let done = false;
    const pending = install('qwen').then((ok) => {
      done = ok;
    });
    await flushPromises();
    expect(done).toBe(false);
    expect(asked).toHaveBeenCalledTimes(1);
    finish();
    await pending;
    expect(done).toBe(true);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('answers at once when nothing had to be fetched', async () => {
    const { install, asked } = build(() => Promise.resolve({ queued: [] }));
    await flushPromises();
    asked.mockClear();
    await expect(install('qwen')).resolves.toBe(true);
    expect(asked).not.toHaveBeenCalled();
  });

  it('answers false when the page it was asked from goes while the files come in', async () => {
    const { install, unmount } = build(queuedOne);
    const pending = install('qwen');
    await flushPromises();
    unmount();
    await expect(pending).resolves.toBe(false);
  });

  it('says why and answers false when the studio refuses the download', async () => {
    const { install } = build(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(install('qwen')).resolves.toBe(false);
    expect(toasts.map((toast) => toast.text)).toEqual([w().common.backendLost]);
  });
});
