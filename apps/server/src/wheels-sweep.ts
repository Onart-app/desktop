import { makeDailyCheck } from '@onart/core';
import { sweepWheels } from '@onart/infra';

import type { DailyCheck, Timers } from '@onart/core';

/** What {@link makeWheelsSweep} needs. */
export interface WheelsSweepDeps {
  /** The engine home in force now, read at each check (a changed `paths.engine` is followed live). */
  readonly home: () => string;
  /** Whether an engine install, update or sync runs now: then nothing is removed. */
  readonly busy: () => boolean;
  /** The time now, epoch ms. */
  readonly now: () => number;
  readonly timers: Timers;
  /** The wheels went. */
  readonly onRemoved: () => void;
  /** A check that failed: the next one tries again. */
  readonly onError: (error: unknown) => void;
}

/** The check of the wheels a stopped install keeps. */
export interface WheelsSweep extends DailyCheck {
  /** Checks now; never rejects. */
  check(): Promise<void>;
}

/**
 * Builds the check that removes the wheels of a stopped engine install once no install has used them for the set time
 * (`WHEELS_KEPT_MS`): at the studio's start, then a day after each check, never while an install runs.
 */
export const makeWheelsSweep = (deps: WheelsSweepDeps): WheelsSweep => {
  const check = async (): Promise<void> => {
    try {
      if (!deps.busy() && (await sweepWheels(deps.home(), deps.now()))) {
        deps.onRemoved();
      }
    } catch (error) {
      deps.onError(error);
    }
  };
  return { check, ...makeDailyCheck(deps.timers, check) };
};
