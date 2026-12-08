import { describe, expect, it } from 'vitest';

import { useEngineQueue, useWaitingStart } from '../../entities/environment/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { fakeEnvironmentStudio } from '../../testing/environment-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useActRetry } from './use-act-retry.ts';

/** The top bar's retry beside what the app root runs for the engine's queue, over a studio in `initial`. */
function mountRetry(studio: ReturnType<typeof fakeEnvironmentStudio>) {
  const mounted = mountHooks(studio.gallery.studio.client, () => {
    useWaitingStart();
    return { retry: useActRetry(), queue: useEngineQueue(), api: useStudioApi() };
  });
  const key = mounted.api.api.orpc.environment.status.key({ type: 'query' });
  return { mounted, key };
}

describe('the retry of a failed engine row', () => {
  it('waits its turn while the other engine installs, then starts after it by the start the settings use', async () => {
    const studio = fakeEnvironmentStudio();
    studio.step(3);
    const { mounted, key } = mountRetry(studio);
    const { retry, queue } = mounted.api;
    await until(() => {
      expect(mounted.queryClient.getQueryData(key)).toMatchObject({ state: 'installing' });
    });

    await retry.retryAct('llama');

    // nothing went to the studio: the press is kept, its row says it waits
    expect(studio.calls).toEqual([]);
    expect(queue.waiting).toEqual({ engine: 'llama', kind: 'retry' });

    studio.finish();
    // the event stream is not joined here: the cache takes what the event would carry
    mounted.queryClient.setQueryData(key, structuredClone(studio.environment));

    await until(() => {
      expect(studio.calls).toEqual(['install']);
    });
    expect(queue.waiting).toBeNull();
    mounted.unmount();
  });

  it('waits its turn when the studio refuses it because the other engine began installing unseen', async () => {
    const studio = fakeEnvironmentStudio({
      state: 'installed',
      version: 'v0.40.0',
      lock: 'a'.repeat(64),
    });
    const { mounted, key } = mountRetry(studio);
    await until(() => {
      expect(mounted.queryClient.getQueryData(key)).toMatchObject({ state: 'installed' });
    });
    // another device started ComfyUI's install; its event has not reached this page yet
    const { llama } = studio.environment;
    studio.environment = {
      ...(llama === undefined ? {} : { llama }),
      state: 'installing',
      step: 'packages',
      index: 7,
      total: 10,
      label: 'packages',
    };
    studio.refuseNext({ code: 'CONFLICT', message: 'ComfyUI is being installed' });

    await mounted.api.retry.retryAct('llama');

    await until(() => {
      expect(mounted.api.queue.waiting).toEqual({ engine: 'llama', kind: 'retry' });
    });
    mounted.unmount();
  });

  it('starts at once when the other engine is idle', async () => {
    const studio = fakeEnvironmentStudio({
      state: 'installed',
      version: 'v0.40.0',
      lock: 'a'.repeat(64),
    });
    const { mounted, key } = mountRetry(studio);
    await until(() => {
      expect(mounted.queryClient.getQueryData(key)).toMatchObject({ state: 'installed' });
    });

    await mounted.api.retry.retryAct('llama');

    expect(studio.calls).toEqual(['install']);
    expect(mounted.api.queue.waiting).toBeNull();
    mounted.unmount();
  });
});
