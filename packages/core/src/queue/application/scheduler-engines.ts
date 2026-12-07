import { AppError } from '@onart/contracts';

import { assertIdle, exclusiveResult } from './scheduler-lane.ts';

import type { Lane } from './scheduler-lane.ts';
import type { EngineKind, EngineState } from '@onart/contracts';

/** The engine states with a process behind them: what a stop has to end, whoever started the process. */
const UP_STATES: ReadonlySet<EngineState> = new Set<EngineState>(['starting', 'loading', 'ready']);

/**
 * The engines a stop has to reach, each read from its own state (a job, a hand load or `startEngines` started it). The state
 * is the supervisor's own, never an answer of the engine: a hung engine must not hold the stop (`Engine.state`). A `failed`
 * one has no process but may be in its restart's back-off: only `stop` calls that off, or it comes back after the stop.
 */
const enginesToStop = (lane: Lane) =>
  lane.deps.engines
    .all()
    .map((entry) => ({ entry, state: entry.engine.state().state }))
    .filter(({ state }) => UP_STATES.has(state) || state === 'failed');

/** Stops the engines that are up, on the lane; `acting` meanwhile, so a memory act asked during the stop answers at once. */
const stopEnginesUp = async (lane: Lane): Promise<readonly EngineKind[]> => {
  lane.state.acting = { controller: new AbortController() };
  try {
    const targets = enginesToStop(lane);
    const kinds = targets
      .filter(({ state }) => UP_STATES.has(state))
      .map(({ entry }) => entry.engine.kind);
    const failed: { kind: EngineKind; message: string }[] = [];
    for (const { entry } of targets) {
      try {
        await entry.engine.stop();
      } catch (error) {
        failed.push({
          kind: entry.engine.kind,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (kinds.length > 0) {
      lane.deps.memory.engineStopped('stop');
    }
    if (failed.length > 0) {
      throw new AppError(
        'ENGINE_FAILED',
        `Could not stop the engine: ${failed.map((f) => `${f.kind} (${f.message})`).join('; ')}`,
        { details: { kind: 'other', failed } },
      );
    }
    return kinds;
  } finally {
    lane.state.acting = undefined;
  }
};

/** `system.stopEngine`: waits for the lane's current work to settle, then stops the engines that are up. */
export const stopEngines = async (
  lane: Lane,
  allowed?: () => Promise<boolean>,
): Promise<readonly EngineKind[]> => {
  assertIdle(lane, 'stop the engine');
  return await exclusiveResult(lane, async () => {
    assertIdle(lane, 'stop the engine');
    return allowed === undefined || (await allowed()) ? stopEnginesUp(lane) : [];
  });
};
