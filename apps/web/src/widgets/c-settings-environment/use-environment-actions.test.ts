import { describe, expect, it } from 'vitest';

import { useStudioApi } from '../../shared/api/index.ts';
import { fakeEnvironmentStudio } from '../../testing/environment-studio.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { useEnvironmentActions } from './use-environment-actions.ts';

describe('useEnvironmentActions: start', () => {
  it('writes the install’s answer into the status once the status has loaded, with the event stream down', async () => {
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    // no event stream is joined here: only the answer can move the hero
    const mounted = mountHooks(studio.gallery.studio.client, () => ({
      actions: useEnvironmentActions(),
      api: useStudioApi(),
    }));
    const { actions, api } = mounted.api;
    const key = api.orpc.environment.status.key({ type: 'query' });
    await until(() => {
      expect(mounted.queryClient.getQueryData(key)).toEqual({ state: 'not-installed' });
    });

    await actions.start('install');

    expect(mounted.queryClient.getQueryData(key)).toMatchObject({ state: 'installing' });
    mounted.unmount();
  });

  it.each([
    ['sync', { version: 'v0.3.4', retry: 'sync' }],
    ['install', { retry: 'install' }],
  ] as const)(
    'retries a failed run with the call the status names (%s)',
    async (call, standing) => {
      const studio = fakeEnvironmentStudio({ state: 'failed', reason: 'x', ...standing });
      const mounted = mountHooks(studio.gallery.studio.client, () => ({
        actions: useEnvironmentActions(),
        api: useStudioApi(),
      }));
      const { actions, api } = mounted.api;
      const key = api.orpc.environment.status.key({ type: 'query' });
      await until(() => {
        expect(mounted.queryClient.getQueryData(key)).toMatchObject({ state: 'failed' });
      });

      await actions.start('retry');

      expect(studio.calls).toEqual([call]);
      mounted.unmount();
    },
  );
});
