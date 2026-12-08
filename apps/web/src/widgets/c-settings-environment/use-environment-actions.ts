import {
  actInputOf,
  failureReportOf,
  restartAfterStop,
  useEngineQueue,
  useEngineStart,
  useEnvironment,
} from '../../entities/environment/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { copyWithToast, showToast } from '../../shared/ui/index.ts';

import type { EnvironmentEngine } from '@onart/contracts';

/** What the section's buttons do: start an install or a sync (the entity's start, with its queue), stop one, copy the failure's report. */
export function useEnvironmentActions() {
  const { client } = useStudioApi();
  const environment = useEnvironment();
  const queue = useEngineQueue();
  const { system, refusals, starting, start } = useEngineStart();

  /** Stops the running install; the toast's «Скасувати» starts it again (the steps that are done are skipped). */
  async function stop(engine: EnvironmentEngine = 'comfy'): Promise<void> {
    // a row that only waits has nothing running: «Зупинити» takes it out of the line
    if (queue.waiting?.engine === engine) {
      queue.take();
      return;
    }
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
