import { setTimeout as sleep } from 'node:timers/promises';

import { AppError, INSTALL_STEP_IDS } from '@onart/contracts';

import { registerEngineRoot } from './shared-engines.ts';

import type { EnvironmentContext } from './environment.ts';
import type { InstallRun } from '@onart/core';

/** How long the switch waits before it asks the queue again. */
const SWITCH_RETRY_MS = 1000;

const updateCancelled = (): AppError =>
  new AppError('CANCELLED', 'the engine update was cancelled');

/**
 * Puts the engine an update built in use: the engines stop through the GPU lane (which refuses while a job runs or waits, so
 * the switch asks again until the queue is quiet, saying so in the run's step, and gives up when the update is cancelled), then
 * `paths.engine` names the built folder. The engine slot is suspended all the while; the run puts it back, now on the new home.
 */
export const switchTo = async (
  home: string,
  run: {
    context: Pick<EnvironmentContext, 'scheduler' | 'settings' | 'layout'>;
    signal: AbortSignal;
    onStep: InstallRun['onStep'];
  },
): Promise<void> => {
  const { scheduler, settings } = run.context;
  const checkLive = (): void => {
    if (run.signal.aborted) throw updateCancelled();
  };
  for (;;) {
    checkLive();
    try {
      await scheduler.stopEngines();
      break;
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'CONFLICT')) throw error;
      run.onStep({
        step: 'record',
        index: INSTALL_STEP_IDS.length,
        total: INSTALL_STEP_IDS.length,
        label: 'switching to the built engine',
        state: 'running',
        line: 'waiting for the running job to finish',
      });
      await sleep(SWITCH_RETRY_MS, undefined, { signal: run.signal }).catch(() => undefined); // an abort ends the wait; the loop's check then cancels
    }
  }
  checkLive();
  await settings.moveEngineQuietly(home);
  // the root now lists this config with the new home, so the other copy keeps what this one uses
  await registerEngineRoot(settings.config(), run.context.layout).catch(() => undefined); // only the other copy's sparing is at stake: the switch stands
};
