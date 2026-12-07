import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computed } from 'vue';

import { createStudioQueries } from '../../shared/api/index.ts';
import { makeFakeGallery } from '../../testing/fake-gallery.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { useReadiness } from './readiness.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';
import type { ModelInfo, ModelTargetFiles } from '@onart/contracts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
});

const info = { id: 'qwen', name: 'Qwen', engine: 'stub', default: true } as ModelInfo;

/** The listing of the model's one file, whole or missing. */
const listing = (present: boolean): ModelTargetFiles[] => [
  {
    id: 'qwen',
    kind: 'model',
    complete: present,
    files: [
      {
        role: 'diffusion',
        name: 'a.safetensors',
        folder: 'f',
        bytes: 100,
        status: present
          ? { state: 'present', root: 'r', readOnly: false, path: 'p' }
          : { state: 'missing' },
      },
    ],
  } as unknown as ModelTargetFiles,
];

function build() {
  const { client } = makeFakeGallery().studio;
  let present = false;
  const files = vi.fn(() => Promise.resolve(listing(present)));
  const studio = { ...client, models: { ...client.models, files } } as unknown as StudioClient;
  const mounted = mountHooks(studio, () =>
    useReadiness({ models: computed(() => [info]), info: computed(() => info) }),
  );
  opened.push(mounted);
  const queries = createStudioQueries(studio);
  return {
    readiness: mounted.api,
    files,
    queryClient: mounted.queryClient,
    key: queries.models.files.key(),
    dataKey: queries.models.files.key({ type: 'query' }),
    arrive: () => {
      present = true;
    },
  };
}

describe('useReadiness', () => {
  it('fetches no listing itself, so opening the studio hashes no file', async () => {
    const { readiness, files } = build();
    await flushPromises();
    expect(files).not.toHaveBeenCalled();
    expect(readiness.value.kind).toBe('ready');
  });

  it('reads a listing something else loaded, and reads it again when an event invalidates it', async () => {
    const { readiness, files, queryClient, key, dataKey, arrive } = build();
    queryClient.setQueryData(dataKey, listing(false));
    await flushPromises();
    expect(readiness.value.kind).toBe('files-missing');

    // (this test client has no stale time, so the listing found is read once more; the studio's own client keeps it fresh)
    files.mockClear();
    arrive();
    await queryClient.invalidateQueries({ queryKey: key });
    await flushPromises();
    expect(files).toHaveBeenCalledTimes(1);
    expect(readiness.value.kind).toBe('ready');
  });
});
