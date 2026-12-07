import type { EngineAbsence, EngineState, EnvironmentStatus } from '@onart/contracts';

/**
 * Why there is no engine to start, from the environment's state (the one source: nothing else tracks an install) and the
 * engine's own: `null` while the engine is up or on its way, and when the environment is installed, waits for a sync or has not
 * been told yet. A stopped or failed engine (or none yet) of an environment that is not installed, being installed or failed is
 * absent for that reason.
 */
export const engineAbsenceOf = (
  install: EnvironmentStatus['state'] | undefined,
  engine: EngineState | undefined,
): EngineAbsence | null => {
  const idle = engine === undefined || engine === 'stopped' || engine === 'failed';
  return idle && (install === 'not-installed' || install === 'installing' || install === 'failed')
    ? install
    : null;
};
