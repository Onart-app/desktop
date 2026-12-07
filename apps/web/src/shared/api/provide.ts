import { inject } from 'vue';

import { createAccessApi } from './access.ts';

import type { AccessApi } from './access.ts';
import type { StudioClient, StudioQueries } from './client.ts';
import type { App, InjectionKey } from 'vue';

/** What components get from the studio API: the raw client and the query utilities. */
export interface StudioApi {
  client: StudioClient;
  orpc: StudioQueries;
}

const STUDIO_API: InjectionKey<StudioApi> = Symbol('studio-api');

/** Makes `api` available to every component of `app` (`useStudioApi`). */
export function provideStudioApi(app: App, api: StudioApi): void {
  app.provide(STUDIO_API, api);
}

/** The studio API of the running app; throws when `provideStudioApi` was not called. */
export function useStudioApi(): StudioApi {
  const api = inject(STUDIO_API);
  if (api === undefined) {
    throw new Error('useStudioApi: provideStudioApi was not called for this app');
  }
  return api;
}

const ACCESS_API: InjectionKey<AccessApi> = Symbol('access-api');

/** Makes `api` the guard page's door to the studio for every component of `app`. */
export function provideAccessApi(app: App, api: AccessApi): void {
  app.provide(ACCESS_API, api);
}

/** The guard page's API: the one `provideAccessApi` gave, else `fetch` at the page's own origin. */
export function useAccessApi(): AccessApi {
  return inject(ACCESS_API, undefined) ?? createAccessApi(location.origin);
}
