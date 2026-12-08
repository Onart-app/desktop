import { setTimeout as sleep } from 'node:timers/promises';

import { AppError, INSTALL_STEP_IDS, sameFolder } from '@onart/contracts';
import { carryLlama, ENGINES_ROOT_RECORD_FILE } from '@onart/infra';

import { enginesRootAt } from './engine-home.ts';
import { otherCopyIn, registerEngineRoot } from './shared-engines.ts';

import type { EnvironmentContext } from './environment.ts';
import type { InstallRun } from '@onart/core';
import type { Logger } from 'pino';

/** How long the switch waits before it asks the queue again. */
const SWITCH_RETRY_MS = 1000;

/**
 * llama.cpp's carry for a switch from the home `from` to `to` ({@link switchTo}'s `carry`): when the engines' root changes (the
 * builds moved into the Onart folder's `engines`), the assistant's folder in use moves with it, so it is found at its new place and
 * not fetched again. Never when another copy of Onart shares the old root (it runs that folder); a folder that cannot move stays,
 * said in the log.
 */
export const llamaCarry =
  (
    context: Pick<EnvironmentContext, 'settings' | 'layout'>,
    homes: { from: string; to: string },
    log: Logger,
  ) =>
  async (): Promise<(() => Promise<void>) | undefined> => {
    const config = context.settings.config();
    const from = enginesRootAt(homes.from, context.layout, config.dataDir);
    const to = enginesRootAt(homes.to, context.layout, config.dataDir);
    if (
      sameFolder(from, to) ||
      (await otherCopyIn(from, ENGINES_ROOT_RECORD_FILE, config)) !== undefined
    ) {
      return undefined;
    }
    const moved = await carryLlama(from, to).catch((error: unknown) => {
      log.warn({ err: error, from, to }, 'llama.cpp could not follow the engines folder and stays');
      return false;
    });
    if (!moved) {
      return undefined;
    }
    log.info({ from, to }, 'llama.cpp followed the engines folder');
    return async () => {
      await carryLlama(to, from).catch((error: unknown) => {
        log.warn({ err: error, from: to, to: from }, 'llama.cpp could not move back');
      });
    };
  };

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
    /**
     * What moves with the engine once the engines are stopped and before `paths.engine` names the new home (llama.cpp's folder when
     * the engines' root changes); answers the act that puts it back, which runs when the switch is refused.
     */
    carry?: (() => Promise<(() => Promise<void>) | undefined>) | undefined;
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
  const back = await run.carry?.();
  try {
    await settings.moveEngineQuietly(home);
  } catch (error) {
    await back?.();
    throw error;
  }
  // the root now lists this config with the new home, so the other copy keeps what this one uses
  await registerEngineRoot(settings.config(), run.context.layout).catch(() => undefined); // only the other copy's sparing is at stake: the switch stands
};
