// The SPA's API layer: the typed oRPC client of the studio, the queries built on it, the event stream with its connection
// state, and the access and not-found checks. Nothing here draws.

export { isUnauthorized } from './access.ts';
export type { AccessApi, UnlockOutcome } from './access.ts';
export { createStudioClient, createStudioQueries } from './client.ts';
export type { StudioClient, StudioQueries } from './client.ts';
export { isNotFound } from './not-found.ts';
export { useSettingActs } from './setting-act.ts';
export { backendLost, noteUnanswered, useBackendLost } from './backend-lost.ts';
export { useConnectionStore } from './connection-store.ts';
export { startEventStream } from './events.ts';
export { provideAccessApi, provideStudioApi, useAccessApi, useStudioApi } from './provide.ts';
