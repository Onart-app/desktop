import { defineStore } from 'pinia';
import { ref } from 'vue';

import type { EnvironmentEngine, EnvironmentStatus } from '@onart/contracts';
import type { EnvironmentAction } from './environment-view.ts';

/** The press of an engine's download or update that waits for the other engine to finish its run. */
export interface WaitingPress {
  engine: EnvironmentEngine;
  kind: EnvironmentAction;
}

/**
 * Whether the engine that is not `engine` installs or updates now: the studio runs one engine at a time and refuses the other's start
 * meanwhile, so a press on `engine` has to wait its turn.
 */
export function otherRuns(
  status: EnvironmentStatus | undefined,
  engine: EnvironmentEngine,
): boolean {
  return engine === 'llama' ? status?.state === 'installing' : status?.llama?.state === 'updating';
}

/**
 * The press that waits its turn (UI state): a download or an update pressed while the other engine installs is kept here, its row says
 * it waits, and the app root starts it when the other run ends. It lives outside the screen, so leaving the first run's engine step
 * or the settings does not lose it. One press waits at a time (the other engine's run holds the studio, so only one row can be pressed).
 */
export const useEngineQueue = defineStore('environment-engine-queue', () => {
  const waiting = ref<WaitingPress | null>(null);

  /**
   * Whether the press has to be held back: one already waits, or the other engine runs now (then this press is kept until that run is done).
   * False: nothing stands in its way and the caller starts it.
   */
  function hold(status: EnvironmentStatus | undefined, press: WaitingPress): boolean {
    if (waiting.value !== null) {
      return true;
    }
    if (!otherRuns(status, press.engine)) {
      return false;
    }
    waiting.value = press;
    return true;
  }

  /** Takes the press out of the line (it starts now, or the row's «Зупинити» was pressed); null when none waits. */
  function take(): WaitingPress | null {
    const press = waiting.value;
    waiting.value = null;
    return press;
  }

  return { waiting, hold, take };
});
