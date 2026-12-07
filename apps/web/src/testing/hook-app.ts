import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { createPinia } from 'pinia';
import { createApp, defineComponent } from 'vue';

import { createStudioQueries, provideStudioApi } from '../shared/api/index.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { App } from 'vue';

/** A set-up function run inside a bare app, and the way out of it. */
export interface MountedHooks<T> {
  /** What `setup` returned. */
  api: T;
  /** The query client the hooks use (a test reads or fills the cache through it). */
  queryClient: QueryClient;
  unmount: () => void;
}

/**
 * Runs `setup` (composables such as `useVote`) inside a bare app with Pinia, TanStack Query and the studio API over `client`: no
 * router, no page, so a test of what an act's flips call does not mount the gallery. Pinia becomes the active one, so `recordAct`
 * and `useActStore()` meet the app's history. `provide` gets the app before it mounts, to provide what a page above the hooks would (a project scope). Call `unmount` when done.
 */
export function mountHooks<T>(
  client: StudioClient,
  setup: () => T,
  provide?: (app: App) => void,
): MountedHooks<T> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let api: T | undefined;
  const app = createApp(
    defineComponent({
      setup() {
        api = setup();
        return () => null;
      },
    }),
  );
  app.use(createPinia()).use(VueQueryPlugin, { queryClient });
  provide?.(app);
  provideStudioApi(app, { client, orpc: createStudioQueries(client) });
  app.mount(document.createElement('div'));
  return {
    api: api as T,
    queryClient,
    unmount: () => {
      app.unmount();
    },
  };
}
