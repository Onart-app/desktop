import { QueryClient } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';

import { createStudioQueries } from '../shared/api/index.ts';
import { fakeModelsStudio, gib } from '../testing/models-studio.ts';
import { applyEvent } from './event-cache.ts';

import type { ModelDownloadEvent, ModelTargetFiles } from '@onart/contracts';

const AT = '2026-10-17T10:00:00.000Z';

function setup() {
  const studio = fakeModelsStudio();
  const orpc = createStudioQueries(studio.gallery.studio.client);
  const queryClient = new QueryClient();
  const key = orpc.models.files.key({ type: 'query' });
  queryClient.setQueryData(key, structuredClone(studio.targets));
  return { orpc, queryClient, key };
}

const download = (
  role: string,
  state: ModelDownloadEvent['state'],
  received = 0,
  variant: string | null = 'int8_convrot',
): ModelDownloadEvent => ({
  target: 'qwen-image-2.1',
  role,
  ...(variant === null ? {} : { variant }),
  name: `${role}.bin`,
  state,
  received,
  total: gib(9.5),
  percent: Math.floor((received / gib(9.5)) * 100),
  run: { received, total: gib(9.5), percent: Math.floor((received / gib(9.5)) * 100) },
});
const event = (data: ModelDownloadEvent) =>
  ({ id: 1, type: 'models.download', at: AT, data }) as never;

describe('applyEvent: models.download', () => {
  it('writes queued and downloading into the file’s overlay without refetching', () => {
    const { orpc, queryClient, key } = setup();
    applyEvent(queryClient, orpc, event(download('diffusion', 'queued')));
    applyEvent(queryClient, orpc, event(download('diffusion', 'downloading', gib(4.75))));
    const targets = queryClient.getQueryData<ModelTargetFiles[]>(key);
    const files = targets?.[0]?.files;
    expect(files?.[1]?.download).toEqual({
      state: 'downloading',
      received: gib(4.75),
      total: gib(9.5),
      percent: 50,
      run: { received: gib(4.75), total: gib(9.5), percent: 50 },
    });
    expect(files?.[1]?.variant?.id).toBe('int8_convrot');
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
  });

  it('finds the file by its variant: the other quants of the role are left alone', () => {
    const { orpc, queryClient, key } = setup();
    applyEvent(queryClient, orpc, event(download('diffusion', 'queued', 0, 'int4_convrot')));
    const files = queryClient.getQueryData<ModelTargetFiles[]>(key)?.[0]?.files ?? [];
    expect(
      files.filter((file) => file.download !== undefined).map((file) => file.variant?.id),
    ).toEqual(['int4_convrot']);
    // an event with no variant names no file of a role that has variants
    applyEvent(queryClient, orpc, event(download('diffusion', 'queued', 0, null)));
    expect(files.filter((file) => file.download !== undefined)).toHaveLength(1);
  });

  it.each(['downloaded', 'failed', 'cancelled'] as const)(
    'invalidates the listing on %s',
    (state) => {
      const { orpc, queryClient, key } = setup();
      applyEvent(queryClient, orpc, event(download('diffusion', state)));
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    },
  );

  it('reads the listing again on models.files, a delete or an undo, and tells the session’s download notes nothing', () => {
    const { orpc, queryClient, key } = setup();
    const helpers = orpc.helpers.list.key({ type: 'query' });
    queryClient.setQueryData(helpers, { items: [] });
    const note = vi.fn();
    const files = { id: 2, type: 'models.files', at: AT, data: { models: ['qwen-image-2.1'] } };
    applyEvent(queryClient, orpc, files as never, { downloads: { note, reset: vi.fn() } });
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    // the decoders' «Для: …» names the installed models, so the helper lists follow
    expect(queryClient.getQueryState(helpers)?.isInvalidated).toBe(true);
    expect(note).not.toHaveBeenCalled();
  });

  it('leaves a cold listing cold and an unknown file alone', () => {
    const { orpc, queryClient, key } = setup();
    queryClient.removeQueries({ queryKey: key });
    applyEvent(queryClient, orpc, event(download('diffusion', 'downloading', 1)));
    expect(queryClient.getQueryData(key)).toBeUndefined();
    const warm = setup();
    applyEvent(warm.queryClient, warm.orpc, event(download('nope', 'queued')));
    const targets = warm.queryClient.getQueryData<ModelTargetFiles[]>(warm.key);
    expect(targets?.flatMap((one) => one.files).every((file) => file.download === undefined)).toBe(
      true,
    );
  });

  it('hands every event to the session’s download notes', () => {
    const { orpc, queryClient } = setup();
    const note = vi.fn();
    const data = download('vae', 'failed');
    applyEvent(queryClient, orpc, event(data), { downloads: { note, reset: vi.fn() } });
    expect(note).toHaveBeenCalledWith(data);
  });
});

describe('applyEvent: the «Моделі зображень» catalog', () => {
  const page = (orpc: ReturnType<typeof setup>['orpc']) =>
    orpc.models.catalog.key({ type: 'infinite', input: { sort: 'popular' } as never });
  const facets = (orpc: ReturnType<typeof setup>['orpc']) =>
    orpc.models.catalogFacets.key({ type: 'query', input: { filters: {} } });
  const card = (orpc: ReturnType<typeof setup>['orpc']) =>
    orpc.models.detail.key({ type: 'query', input: { id: 'qwen-image-2.1' } });
  const stale = (queryClient: QueryClient, keys: readonly (readonly unknown[])[]) =>
    keys.map((key) => queryClient.getQueryState(key as never)?.isInvalidated);

  it('writes the progress into a listing a card asked for by model too, not only the bare one', () => {
    const { orpc, queryClient } = setup();
    const named = orpc.models.files.key({ type: 'query', input: { models: ['qwen-image-2.1'] } });
    queryClient.setQueryData(named, structuredClone(fakeModelsStudio().targets));
    applyEvent(queryClient, orpc, event(download('diffusion', 'downloading', gib(4.75))));
    const files = queryClient.getQueryData<ModelTargetFiles[]>(named)?.[0]?.files ?? [];
    expect(files.find((file) => file.download !== undefined)?.download?.percent).toBe(50);
  });

  it.each(['downloaded', 'failed', 'cancelled'] as const)(
    'reads the loaded pages, the counts and the cards again when a file ends (%s)',
    (state) => {
      const { orpc, queryClient } = setup();
      for (const key of [page(orpc), facets(orpc), card(orpc)]) {
        queryClient.setQueryData(key, {});
      }
      applyEvent(queryClient, orpc, event(download('diffusion', state)));
      expect(stale(queryClient, [page(orpc), facets(orpc), card(orpc)])).toEqual([
        true,
        true,
        true,
      ]);
    },
  );

  it('reads models.list again when a file ends or files are deleted: the panel offers what is on disk', () => {
    const { orpc, queryClient } = setup();
    const list = orpc.models.list.key({ type: 'query' });
    queryClient.setQueryData(list, {});
    applyEvent(queryClient, orpc, event(download('diffusion', 'downloading', 1)));
    expect(stale(queryClient, [list])).toEqual([false]);
    applyEvent(queryClient, orpc, event(download('diffusion', 'downloaded')));
    expect(stale(queryClient, [list])).toEqual([true]);
    queryClient.setQueryData(list, {});
    const files = { id: 3, type: 'models.files', at: AT, data: { models: ['qwen-image-2.1'] } };
    applyEvent(queryClient, orpc, files as never);
    expect(stale(queryClient, [list])).toEqual([true]);
  });

  it('leaves the catalog alone for a progress tick', () => {
    const { orpc, queryClient } = setup();
    queryClient.setQueryData(page(orpc), {});
    applyEvent(queryClient, orpc, event(download('diffusion', 'downloading', 1)));
    expect(stale(queryClient, [page(orpc)])).toEqual([false]);
  });

  it('reads the catalog and its counts again when the card changes size, not when only its free memory moves', () => {
    const { orpc, queryClient } = setup();
    const status = orpc.system.status.key({ type: 'query' });
    const gpu = (totalMb: number, freeMb: number) =>
      ({
        id: 4,
        type: 'gpu.status',
        at: AT,
        data: { name: 'RTX', totalMb, freeMb, foreign: [] },
      }) as never;
    queryClient.setQueryData(status, { gpu: null });
    for (const key of [page(orpc), facets(orpc)]) {
      queryClient.setQueryData(key, {});
    }
    // the first reading of the card: the catalog said «відеокарту не визначено»
    applyEvent(queryClient, orpc, gpu(12_288, 6000));
    expect(stale(queryClient, [page(orpc), facets(orpc)])).toEqual([true, true]);
    for (const key of [page(orpc), facets(orpc)]) {
      queryClient.setQueryData(key, {});
    }
    applyEvent(queryClient, orpc, gpu(12_288, 5000));
    expect(stale(queryClient, [page(orpc), facets(orpc)])).toEqual([false, false]);
    applyEvent(queryClient, orpc, gpu(24_576, 5000));
    expect(stale(queryClient, [page(orpc), facets(orpc)])).toEqual([true, true]);
  });

  it('reads the assistant and LoRA catalogs again when the card changes size, as the image catalog is', () => {
    const { orpc, queryClient } = setup();
    const gpu = (totalMb: number) =>
      ({
        id: 4,
        type: 'gpu.status',
        at: AT,
        data: { name: 'RTX', totalMb, freeMb: 5000, foreign: [] },
      }) as never;
    const keys = [orpc.llm.hubList.key(), orpc.loras.hubList.key()];
    queryClient.setQueryData(orpc.system.status.key({ type: 'query' }), { gpu: null });
    for (const key of keys) {
      queryClient.setQueryData(key, {});
    }
    applyEvent(queryClient, orpc, gpu(12_288));
    expect(stale(queryClient, keys)).toEqual([true, true]);
    for (const key of keys) {
      queryClient.setQueryData(key, {});
    }
    applyEvent(queryClient, orpc, gpu(12_288));
    expect(stale(queryClient, keys)).toEqual([false, false]);
  });

  it('reads the catalog and models.list again when the settings change (a variant, a parameter)', () => {
    const { orpc, queryClient } = setup();
    const list = orpc.models.list.key({ type: 'query' });
    for (const key of [page(orpc), facets(orpc), card(orpc), list]) {
      queryClient.setQueryData(key, {});
    }
    applyEvent(queryClient, orpc, { id: 2, type: 'settings.changed', at: AT, data: {} } as never);
    expect(stale(queryClient, [page(orpc), facets(orpc), card(orpc), list])).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});
