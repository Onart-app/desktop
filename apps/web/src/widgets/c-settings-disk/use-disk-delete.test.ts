import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

import { useActStore } from '../../shared/lib/index.ts';
import { clearToasts } from '../../shared/ui/index.ts';
import { fakeProject, makeFakeStudio } from '../../testing/fake-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useDiskDelete } from './use-disk-delete.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { MountedHooks } from '../../testing/hook-app.ts';
import type { StorageFree, StorageItem } from '@onart/contracts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

/** The fake studio's client with some procedures of some groups replaced (the others reject as «not faked»). */
function withCalls(groups: Record<string, Record<string, unknown>>): StudioClient {
  const base = makeFakeStudio().client as unknown as Record<string, Record<string, unknown>>;
  const next = { ...base };
  for (const [group, calls] of Object.entries(groups)) {
    next[group] = { ...base[group], ...calls };
  }
  return next as unknown as StudioClient;
}

/** `useDiskDelete` in a bare app with a router that holds the studio page's two routes. */
function mountDisk(client: StudioClient) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'studio', component: { render: () => null } },
      { path: '/p/:projectId', name: 'project', component: { render: () => null } },
    ],
  });
  const mounted = mountHooks(
    client,
    () => useDiskDelete(),
    (app) => {
      app.use(router);
    },
  );
  return { ...mounted, router };
}

const row = (key: string, free: StorageFree): StorageItem => ({
  key,
  kind: free.via === 'engine-build' ? 'engine' : 'diffusion',
  label: key,
  place: 'place',
  folder: 'folder',
  drive: 'E:',
  path: `E:\\${key}`,
  bytes: 1000,
  owner: 'studio',
  usedBy: [],
  free,
});

const deleted = (holdId: string) => ({
  holdId,
  removed: [],
  kept: [],
  profiles: [],
  freedBytes: 1000,
  broken: [],
});

describe('«Видалити» of the section', () => {
  it('deletes each ticked row once through its own call, and one «Скасувати» undoes every one', async () => {
    const deleteFile = vi.fn(() => Promise.resolve(deleted('hold_a')));
    const lora = vi.fn(() => Promise.resolve(deleted('hold_b')));
    const undoFile = vi.fn(() => Promise.resolve({}));
    const undoLora = vi.fn(() => Promise.resolve({}));
    const mounted = mountDisk(
      withCalls({
        models: { deleteFile, undoDelete: undoFile },
        loras: { delete: lora, undoDelete: undoLora },
      }),
    );
    opened.push(mounted);
    const acts = useActStore();
    const before = acts.rows.length;

    const went = await mounted.api.run([
      row('qwen', {
        via: 'model-file',
        model: 'qwen',
        root: 'E:/m',
        path: 'diffusion/qwen.safetensors',
      }),
      row('style', { via: 'lora', name: 'style' }),
    ]);

    expect(went).toBe(true);
    expect(deleteFile).toHaveBeenCalledTimes(1);
    expect(lora).toHaveBeenCalledTimes(1);
    expect(acts.rows.length).toBe(before + 1);
    expect((await acts.flipLatest('undo')).kind).toBe('done');
    expect(undoFile).toHaveBeenCalledWith({ holdId: 'hold_a' });
    expect(undoLora).toHaveBeenCalledWith({ holdId: 'hold_b' });
  });

  it('asks before any call when an engine build is ticked, and removes it only on «Видалити»', async () => {
    const removeBuild = vi.fn(() =>
      Promise.resolve({ freedBytes: 1000, kept: { files: 0, bytes: 0 } }),
    );
    const mounted = mountDisk(withCalls({ storage: { removeBuild } }));
    opened.push(mounted);

    const run = mounted.api.run([row('comfy-v0.40', { via: 'engine-build', key: 'comfy-v0.40' })]);
    await until(() => {
      expect(mounted.api.buildAsk.open.value).toBe(true);
    });
    expect(removeBuild).not.toHaveBeenCalled();
    mounted.api.buildAsk.confirm();

    expect(await run).toBe(true);
    expect(removeBuild).toHaveBeenCalledTimes(1);
    expect(removeBuild).toHaveBeenCalledWith({ key: 'comfy-v0.40' });
  });

  it('a refused ask changes nothing', async () => {
    const removeBuild = vi.fn();
    const mounted = mountDisk(withCalls({ storage: { removeBuild } }));
    opened.push(mounted);

    const run = mounted.api.run([row('comfy-v0.40', { via: 'engine-build', key: 'comfy-v0.40' })]);
    await until(() => {
      expect(mounted.api.buildAsk.open.value).toBe(true);
    });
    mounted.api.buildAsk.setOpen(false);

    expect(await run).toBe(false);
    expect(removeBuild).not.toHaveBeenCalled();
  });

  it('a collection goes to the trash, never for good, and its undo brings it and its frames back', async () => {
    const remove = vi.fn(() =>
      Promise.resolve({ id: 'p1', frames: 2, assets: 0, trashed: ['f1', 'f2'] }),
    );
    const undelete = vi.fn(() => Promise.resolve({ name: 'standartnyi' }));
    const restore = vi.fn(() => Promise.resolve({ items: [] }));
    const mounted = mountDisk(
      withCalls({ projects: { delete: remove, undelete }, frames: { restore } }),
    );
    opened.push(mounted);
    const item = {
      ...row('standartnyi', { via: 'project', projectId: 'p1' as never }),
      kind: 'project' as const,
    };

    expect(await mounted.api.run([item])).toBe(true);
    expect(remove).toHaveBeenCalledWith({ id: 'p1' });

    expect((await useActStore().flipLatest('undo')).kind).toBe('done');
    expect(undelete).toHaveBeenCalledWith({ id: 'p1' });
    expect(restore).toHaveBeenCalledWith({ ids: ['f1', 'f2'] });
  });

  it('a collection open in the gallery is left for another of its workspace before it goes', async () => {
    const studio = makeFakeStudio();
    const open = fakeProject('open');
    const other = fakeProject('other');
    studio.projects = [open, other];
    const remove = vi.fn(() =>
      Promise.resolve({ id: open.id, frames: 0, assets: 0, trashed: [] as string[] }),
    );
    const client = {
      ...studio.client,
      projects: { ...studio.client.projects, delete: remove },
    } as unknown as StudioClient;
    const mounted = mountDisk(client);
    opened.push(mounted);
    await mounted.router.push({ name: 'project', params: { projectId: open.id } });
    await until(() => {
      expect(mounted.router.currentRoute.value.params.projectId).toBe(open.id);
      expect(mounted.queryClient.getQueryCache().findAll({ type: 'active' })).not.toHaveLength(0);
      expect(mounted.queryClient.getQueryCache().findAll({ type: 'active' })[0]?.state.status).toBe(
        'success',
      );
    });

    expect(
      await mounted.api.run([
        {
          ...row('open', { via: 'project', projectId: open.id }),
          kind: 'project' as const,
        },
      ]),
    ).toBe(true);

    await until(() => {
      expect(mounted.router.currentRoute.value.params.projectId).toBe(other.id);
    });
    expect(remove).toHaveBeenCalledWith({ id: open.id });
  });
});
