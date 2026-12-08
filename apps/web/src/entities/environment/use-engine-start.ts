import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { ref, watch } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { otherRuns, useEngineQueue } from './engine-queue.ts';
import { actInputOf, mustStopComfy, runFor } from './environment-view.ts';
import { startFailureOf } from './problems.ts';
import { useEnvironment } from './queries.ts';

import type { EnvironmentEngine, InstallWay } from '@onart/contracts';
import type { EnvironmentAction } from './environment-view.ts';

/** What stands under a button for a start the studio did not take: the refusal's lines and way out, or the one line of a failure. */
export interface StartRefusal {
  lines: string[];
  way: InstallWay | null;
}

const NONE: StartRefusal = { lines: [], way: null };

/** What stands for a start the studio refused: the refusal's lines and way out, or the one line of a failure. */
const refusalOf = (
  failure: Exclude<ReturnType<typeof startFailureOf>, { kind: 'conflict' }>,
): StartRefusal =>
  failure.kind === 'refused'
    ? { lines: failure.lines, way: failure.way }
    : { lines: [failure.text], way: null };

/**
 * The engine's start, one mechanic for every press of it (the settings' button, the top bar's «Повторити» on a failed engine row): an
 * install, a retry or a sync of `engine`, ComfyUI stopped first when it idles (the server refuses to touch a running one). The studio
 * runs one engine at a time, so a press while the other engine installs is kept in `useEngineQueue` (its row says it waits) and the app
 * root starts it when that run ends. The answer is written into the cached status only when no event got there first, so a late answer
 * never rolls the steps back; a `CONFLICT` refetches the status and the queue. Call it in `setup`.
 */
export function useEngineStart() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const environment = useEnvironment();
  const queue = useEngineQueue();
  const system = useQuery(orpc.system.status.queryOptions());
  const statusKey = orpc.environment.status.key({ type: 'query' });

  /** Why the last start did not go ahead: one short line each, and the way out of the first problem. */
  const refusals = ref<StartRefusal>(NONE);
  /** A start is on its way (the button waits; the events then carry the install). */
  const starting = ref(false);

  /**
   * Makes the cached status and the queue fresh again after a `CONFLICT` (someone else changed them, another device or an event not
   * here yet); when the fresh status shows the other engine's run, the press waits its turn as if pressed now, never lost.
   */
  async function settleConflict(kind: EnvironmentAction, engine: EnvironmentEngine): Promise<void> {
    void queryClient.invalidateQueries({ queryKey: orpc.system.status.key() });
    await queryClient.invalidateQueries({ queryKey: orpc.environment.status.key() });
    queue.hold(queryClient.getQueryData(statusKey), { engine, kind });
  }

  /** The studio's calls of one start: ComfyUI stopped first when it idles, then the install or sync; the answer goes into the cache unless an event got there first. */
  async function call(kind: EnvironmentAction, engine: EnvironmentEngine): Promise<void> {
    const updatedAt = queryClient.getQueryState(statusKey)?.dataUpdatedAt;
    if (mustStopComfy(engine, system.data.value?.engine.state)) {
      await client.system.stopEngine();
    }
    const run = actInputOf(engine);
    const answer = await (runFor(kind, environment.data.value, engine) === 'sync'
      ? client.environment.sync(run)
      : client.environment.install(run));
    if (queryClient.getQueryState(statusKey)?.dataUpdatedAt === updatedAt) {
      queryClient.setQueryData(statusKey, answer);
    }
  }

  /** The start of one engine that is on its way, and what ends when it has. */
  let onItsWay: { engine: EnvironmentEngine; done: Promise<unknown> } | null = null;

  /** One start's calls; never rejects: a refusal is its answer. */
  async function begin(
    kind: EnvironmentAction,
    engine: EnvironmentEngine,
  ): Promise<StartRefusal | null> {
    starting.value = true;
    refusals.value = NONE;
    try {
      await call(kind, engine);
      return null;
    } catch (error) {
      const failure = startFailureOf(error);
      if (failure.kind === 'conflict') {
        await settleConflict(kind, engine);
        return null;
      }
      refusals.value = refusalOf(failure);
      return refusals.value;
    } finally {
      starting.value = false;
    }
  }

  /**
   * Starts `kind` of `engine`. Resolves with the refusal the studio gave (also kept in `refusals`), or null when it went ahead, waits its
   * turn or was a conflict that only refetched. A second press of the engine whose start is on its way is the same press; a press of the
   * other engine goes after that start, by the same start, so it is never lost and waits its turn if that one installs.
   */
  function start(
    kind: EnvironmentAction,
    engine: EnvironmentEngine = 'comfy',
  ): Promise<StartRefusal | null> {
    if (onItsWay !== null) {
      const { engine: running, done } = onItsWay;
      return running === engine ? Promise.resolve(null) : done.then(() => start(kind, engine));
    }
    if (queue.hold(environment.data.value, { engine, kind })) {
      return Promise.resolve(null);
    }
    const turn = begin(kind, engine).finally(() => {
      onItsWay = null;
    });
    onItsWay = { engine, done: turn };
    return turn;
  }

  return { system, refusals, starting, start };
}

/**
 * Starts the press that waited its turn (`useEngineQueue`) once the other engine's run is over, on whichever screen he is, by the
 * same start every press makes. The app root calls it once.
 */
export function useWaitingStart(): void {
  const environment = useEnvironment();
  const queue = useEngineQueue();
  const { start } = useEngineStart();
  watch(
    () => queue.waiting !== null && !otherRuns(environment.data.value, queue.waiting.engine),
    (ready) => {
      const press = ready ? queue.take() : null;
      if (press !== null) {
        void start(press.kind, press.engine);
      }
    },
    { immediate: true },
  );
}
