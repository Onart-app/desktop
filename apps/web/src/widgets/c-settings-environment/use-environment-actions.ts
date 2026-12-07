import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { ref } from 'vue';

import {
  actInputOf,
  failureReportOf,
  mustStopComfy,
  restartAfterStop,
  runFor,
  startFailureOf,
  useEnvironment,
} from '../../entities/environment/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { copyWithToast, showToast } from '../../shared/ui/index.ts';

import type { EnvironmentAction } from '../../entities/environment/index.ts';
import type { EnvironmentEngine, InstallWay } from '@onart/contracts';

/** What the section's buttons do: start an install or a sync, stop one, copy the failure's report. */
export function useEnvironmentActions() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const environment = useEnvironment();
  const system = useQuery(orpc.system.status.queryOptions());
  const statusKey = orpc.environment.status.key({ type: 'query' });

  /** Why the last start did not go ahead: one short line each, under the button, and the way out of the first problem. */
  const refusals = ref<{ lines: string[]; way: InstallWay | null }>({ lines: [], way: null });
  /** A start is on its way (the button waits; the events then carry the install). */
  const starting = ref(false);

  /** Makes the cached status and the queue fresh again after a `CONFLICT`: someone else changed them. */
  function refetch(): void {
    void queryClient.invalidateQueries({ queryKey: orpc.environment.status.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.system.status.key() });
  }

  /**
   * Installs (or retries, or syncs): an engine that runs idle is stopped first (the server refuses to touch a
   * running one). The answer is written into the cache only when no event got there first, so a late answer
   * never rolls the steps back. A refusal shows under the button, `CONFLICT` refetches.
   */
  async function start(
    kind: EnvironmentAction,
    engine: EnvironmentEngine = 'comfy',
  ): Promise<void> {
    if (starting.value) {
      return;
    }
    starting.value = true;
    refusals.value = { lines: [], way: null };
    const updatedAt = queryClient.getQueryState(statusKey)?.dataUpdatedAt;
    try {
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
    } catch (error) {
      const failure = startFailureOf(error);
      if (failure.kind === 'conflict') {
        refetch();
      } else {
        refusals.value =
          failure.kind === 'refused'
            ? { lines: failure.lines, way: failure.way }
            : { lines: [failure.text], way: null };
      }
    } finally {
      starting.value = false;
    }
  }

  /** Stops the running install; the toast's «Скасувати» starts it again (the steps that are done are skipped). */
  async function stop(engine: EnvironmentEngine = 'comfy'): Promise<void> {
    try {
      const answer = await client.environment.cancel(actInputOf(engine));
      const again = restartAfterStop(answer, engine);
      showToast({
        text: w().web.widgets.cSettingsEnvironment.installStopped,
        action: {
          label: w().common.undo,
          run: () => {
            void start(again, engine);
          },
        },
      });
    } catch {
      showToast({ text: w().common.backendSilent, failed: true });
    }
  }

  /** Puts the failed install's (or llama.cpp's update's) report on the clipboard. */
  async function copyReport(engine: EnvironmentEngine = 'comfy'): Promise<void> {
    const text = failureReportOf(environment.data.value, engine);
    if (text !== undefined) {
      await copyWithToast(text, w().web.widgets.cSettingsEnvironment.reportCopied);
    }
  }

  return { system, refusals, starting, start, stop, copyReport };
}
