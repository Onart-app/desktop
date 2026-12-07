import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { framesWord, useActStore } from '../../shared/lib/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useEnvironment } from '../../entities/environment/index.ts';
import { useApiActions } from './api-actions.ts';
import { useRefine } from './use-refine.ts';

import type { MountedHooks } from '../../testing/hook-app.ts';
import type { ProjectId } from '@onart/contracts';

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

/** Three frames of the first project; `comfy` makes their model run on ComfyUI, `engine` is what `environment.status` answers. */
function build(options: { comfy?: boolean; engine?: 'not-installed' | 'installed' } = {}) {
  const gallery = makeFakeGallery();
  const home = (gallery.studio.projects[0]?.id ?? '') as ProjectId;
  gallery.frames = [0, 1, 2].map(() => fakeFrame({ projectId: home }));
  if (options.comfy === true) {
    gallery.models = gallery.models.map((model) => ({ ...model, engine: 'comfy' }));
  }
  const client = gallery.studio.client as unknown as Record<string, Record<string, unknown>>;
  const state =
    options.engine === 'installed'
      ? { state: 'installed', version: '1', current: true }
      : { state: 'not-installed' };
  gallery.studio.client = {
    ...client,
    environment: { status: () => Promise.resolve(state) },
  } as unknown as typeof gallery.studio.client;
  const mounted = mountHooks(gallery.studio.client, () => ({
    api: useApiActions(
      () => undefined,
      undefined,
      () => false,
    ),
    refine: useRefine(),
    environment: useEnvironment(),
  }));
  opened.push(mounted);
  return {
    gallery,
    ids: gallery.frames.map((frame) => frame.id),
    hooks: mounted.api,
    /** Waits until the page has read the environment, which the guard reads. */
    loaded: () =>
      until(() => {
        expect(mounted.api.environment.data.value).toBeDefined();
      }),
  };
}

const rowLabels = (): string[] => useActStore().rows.map((row) => row.label);
const said = (): string[] => toasts.map((toast) => toast.text);

describe('a procedure over a selection', () => {
  it('sends every frame and records one row, however many', async () => {
    const { gallery, ids, hooks } = build({ engine: 'installed' });
    await hooks.api.postProcessMany(ids, 'whiten');
    expect(gallery.calls.postprocess.map((call) => call.frameId)).toEqual(ids);
    expect(rowLabels()).toEqual([`${w().web.entities.frame.submit.whiten}: ${framesWord(3)}`]);
  });
});

describe('a procedure that needs an engine that is not installed', () => {
  it('sends nothing and says so; a local pixel step still goes', async () => {
    const { gallery, ids, hooks, loaded } = build({ comfy: true });
    await loaded();
    await hooks.api.postProcess(ids[0] as never, 'upscale-2048');
    await hooks.api.postProcessMany(ids, 'cutout');
    expect(gallery.calls.postprocess).toEqual([]);
    expect(said()).toEqual([w().web.shared.lib.engineWords.engineMissing]);
    // and offers the way out, as every window door does
    expect(toasts.map((toast) => ('action' in toast ? toast.action?.label : null))).toEqual([
      w().common.engineDownload,
    ]);
    await hooks.api.postProcessMany(ids, 'whiten');
    expect(gallery.calls.postprocess).toHaveLength(3);
  });

  it('stops «Деталізувати» too, before it submits', async () => {
    const { gallery, ids, hooks, loaded } = build({ comfy: true });
    await loaded();
    await hooks.refine(ids[0] as never);
    expect(gallery.calls.submit).toEqual([]);
    expect(said()).toContain(w().web.shared.lib.engineWords.engineMissing);
  });
});
