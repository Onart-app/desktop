import type { EventBus, UpdateActUse } from '@onart/core';
import type { EnvironmentProcedures } from './environment.ts';
import type { EnvironmentStatus } from '@onart/contracts';

/** The engine install's step as the update act shows it: only a run that works reads as one, any other state is none. */
const engineStepOf = (
  status: EnvironmentStatus,
): { readonly index: number; readonly total: number } | null =>
  status.state === 'installing' ? { index: status.index, total: status.total } : null;

/**
 * Tells the act how the engine behind the app's pin is built, so «Оновити» ends with the engine it brought: the first start of a new
 * version follows the pin by itself (a build aside, swapped in when it passed), and its steps are the act's last. Every
 * `environment.status` moves the act; the status standing at the call is read once (the build may have begun before this ran).
 * The act ignores it all unless this start was the first after an update.
 */
export const followEngineStep = (
  act: Pick<UpdateActUse, 'engine'>,
  bus: Pick<EventBus, 'subscribe'>,
  environment: Pick<EnvironmentProcedures, 'status'>,
  onError: (error: unknown) => void,
): void => {
  bus.subscribe((event) => {
    if (event.type === 'environment.status') {
      act.engine(engineStepOf(event.data));
    }
  });
  environment
    .status()
    .then((status) => {
      act.engine(engineStepOf(status));
    })
    .catch(onError);
};
