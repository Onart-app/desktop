import { MutationCache, QueryCache, QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { createPinia } from 'pinia';
import { createApp } from 'vue';

import { useAgentPulse } from '../entities/agent/index.ts';
import { useNoteSignal, useVersionSignal } from '../entities/frame/index.ts';
import { keepDraft } from '../features/compose/index.ts';
import { useWindowDoor } from '../features/window-door/index.ts';
import { useDownloadsRun } from '../entities/downloads/index.ts';
import { useHelperDownloadsStore } from '../entities/helpers/index.ts';
import { useLlmDownloadsStore } from '../entities/llm/index.ts';
import { useLoraDownloadsStore } from '../entities/lora/index.ts';
import { useModelDownloadsStore } from '../entities/model-files/index.ts';
import { useWorkspaceStore } from '../entities/workspace/index.ts';
import {
  createStudioQueries,
  isUnauthorized,
  provideAccessApi,
  provideStudioApi,
  startEventStream,
  useConnectionStore,
} from '../shared/api/index.ts';
import { useFinishedStore } from '../shared/lib/index.ts';
import { agentBuild, becomeReady, firstRouteMounted, installAgentHandle } from './agent-handle.ts';
import { sendToGuard } from './access-guard.ts';
import { rereadOnSideSwitch } from './side-switch.ts';
import { serverPin } from './server-pin.ts';
import AppRoot from './c-app-root/index.vue';
import { applyEvent } from './event-cache.ts';
import { startPageWatch } from './page-watch.ts';
import { createStudioRouter } from './router.ts';
import { START_SPLASH, START_SPLASH_STILL } from './start-splash.ts';

import type { EventListeners } from './event-cache.ts';
import type { StartSplash } from './start-splash.ts';

import type { DraftSeam } from '../features/compose/index.ts';
import type { AccessApi, StudioClient } from '../shared/api/index.ts';
import type { Pinia } from 'pinia';
import type { App as VueApp } from 'vue';
import type { RouterHistory } from 'vue-router';

/** What `createStudioApp` is built from. */
export interface StudioAppOptions {
  client: StudioClient;
  history: RouterHistory;
  /** Reconnect delay of the event stream; tests shorten it. */
  retryDelay?: (attempt: number) => number;
  /**
   * Show the start splash (the Onart intro) until the app is `ready`: `main.ts` passes `startSplashWanted()`, true on
   * the first load in a window only. `'still'`: the shell's start page already played the intro in this window,
   * so the splash starts on the still wordmark. Off by default, so no test meets it.
   */
  splash?: StartSplash;
  /** The guard page's two open calls; `fetch` at the page's own origin unless a test brings its own. */
  access?: AccessApi;
  /** Where the parameters panel's draft is kept, one per workspace, through a reload; none keeps it only for the life of the page (a test's app). */
  draft?: DraftSeam;
}

/** The built SPA: mount `app`, then `start()` the event stream. */
export interface StudioApp {
  app: VueApp;
  queryClient: QueryClient;
  /** Starts following the server's events into the query cache; returns the function that stops it. */
  start: () => () => void;
  /**
   * Resolves when the first route is mounted and `system.status` has settled; `<html data-onart-ready="1">` is
   * set then (the agent API's reload waits for it). Never rejects.
   */
  ready: Promise<void>;
}

/** The session's own listeners of events, beside the query cache (`applyEvent`): each one is a store of `pinia`. */
function eventListeners(pinia: Pinia): EventListeners {
  const windowDoor = useWindowDoor(pinia);
  return {
    downloads: useModelDownloadsStore(pinia),
    loras: useLoraDownloadsStore(pinia),
    llm: useLlmDownloadsStore(pinia),
    helpers: useHelperDownloadsStore(pinia),
    notes: useNoteSignal(pinia),
    agent: useAgentPulse(pinia),
    versions: useVersionSignal(pinia),
    finished: useFinishedStore(pinia),
    run: useDownloadsRun(pinia),
    window: {
      hear: (event) => {
        windowDoor.hear(event);
      },
    },
  };
}

/**
 * The query client: events keep the cache fresh, so there is no refetch on focus (a reconnect refetches all); a call the studio refuses
 * `UNAUTHORIZED` is not retried, and `onError` hears every failed query and mutation.
 */
function studioQueryClient(onError: (error: unknown) => void): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        refetchOnWindowFocus: false,
        retry: (count, error) => count < 1 && !isUnauthorized(error),
      },
    },
  });
}

/**
 * Keeps the parameters panel's draft in `seam`, if there is one, for the workspace this device shows (the page says which; the
 * anonymous session's panel lives in memory only, and it is never this device's last workspace). Returns the function that stops it.
 */
function keepShownDraft(seam: DraftSeam | undefined, pinia: Pinia): (() => void) | undefined {
  const workspace = useWorkspaceStore(pinia);
  return seam === undefined
    ? undefined
    : keepDraft(
        seam,
        () =>
          workspace.shown ??
          (workspace.lastId === null ? null : { id: workspace.lastId, session: false }),
        pinia,
      );
}

/**
 * Builds the SPA's providers: Pinia, TanStack Query, the router and the
 * studio API, plus the event stream that keeps the query cache live. It marks the page ready for the agent
 * API (`data-onart-ready` on `<html>`, always) and, in the instance SPA build only (`__ONART_AGENT__`),
 * exposes `window.__onart = { router, queryClient, pinia, ready }` for agents' `/eval`.
 */
export function createStudioApp({
  client,
  history,
  retryDelay,
  splash = false,
  access,
  draft,
}: StudioAppOptions): StudioApp {
  const app = createApp(AppRoot);
  const pinia = createPinia();
  const router = createStudioRouter(history);
  // A call, query or mutation the studio refuses `UNAUTHORIZED` means this device has not entered the password:
  // the SPA goes to the guard page, and a refused query is not retried.
  const unauthorized = (error: unknown): void => {
    if (isUnauthorized(error)) {
      sendToGuard(router);
    }
  };
  const queryClient = studioQueryClient(unauthorized);
  const orpc = createStudioQueries(client);
  app.use(pinia).use(VueQueryPlugin, { queryClient }).use(router);
  provideStudioApi(app, { client, orpc });
  if (access !== undefined) {
    provideAccessApi(app, access);
  }
  const ready = becomeReady({
    router,
    root: document.documentElement,
    fetchStatus: () => queryClient.query(orpc.system.status.queryOptions()),
  });
  if (agentBuild()) {
    installAgentHandle(window, { router, queryClient, pinia, ready });
  }
  if (splash) {
    // the splash leaves with the first route mounted: it is not held by `system.status`, which only the agents' readiness waits for
    app.provide(START_SPLASH, firstRouteMounted(router));
    if (splash === 'still') {
      app.provide(START_SPLASH_STILL, true);
    }
  }

  const start = (): (() => void) => {
    const connection = useConnectionStore(pinia);
    const listeners = eventListeners(pinia);
    const page = startPageWatch();
    const build = serverPin();
    const stopDraft = keepShownDraft(draft, pinia);
    const stopSide = rereadOnSideSwitch(queryClient, orpc);
    void build.check();
    const stopStream = startEventStream({
      client,
      ...(retryDelay === undefined ? {} : { retryDelay }),
      onEvent: (event) => {
        try {
          applyEvent(queryClient, orpc, event, listeners);
        } catch (error) {
          // A broken handler must not drop the stream: report it and carry on.
          console.error('event handler failed', event.type, error);
        }
      },
      onResumed: () => {
        void queryClient.invalidateQueries();
        page.checkFresh();
        void build.check();
      },
      onUnauthorized: () => {
        sendToGuard(router);
      },
      recheckOn: () => connection.unanswered,
      onState: (state) => {
        connection.state = state;
      },
      onLastEventId: (id) => {
        connection.lastEventId = id;
      },
    });
    return () => {
      stopDraft?.();
      stopSide();
      page.stop();
      stopStream();
    };
  };
  return { app, queryClient, start, ready };
}
