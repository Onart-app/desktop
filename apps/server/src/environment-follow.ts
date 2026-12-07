import type { EventBus, ManageEnvironment } from '@onart/core';
import type { Logger } from 'pino';

/**
 * Makes the installed engine follow the app's pin with no press: owed from the unit's open, asked at once and again each time the
 * queue or the engine changes state while work or a live engine holds it back, until the follow starts, fails or has nothing to do.
 * The listener lives and dies with the unit's bus; a stopped environment answers `done`.
 */
export const followPin = (
  environment: Pick<ManageEnvironment, 'follow'>,
  context: { bus: EventBus; log: Logger },
): void => {
  const engineLog = context.log.child({ module: 'engine' });
  let owed = true;
  let asking = false;
  let changes = 0;
  const ask = async (): Promise<void> => {
    if (!owed || asking) return; // a change that comes while it is asked is seen by the loop below
    asking = true;
    try {
      let seen: number;
      do {
        seen = changes;
        owed = (await environment.follow()) === 'waiting';
      } while (owed && changes !== seen);
    } catch (error) {
      owed = false; // no retry loop: a press or the next start tries again
      engineLog.error({ err: error }, 'the engine could not follow the app’s pin');
    } finally {
      asking = false;
    }
  };
  context.bus.subscribe((event) => {
    if (event.type === 'queue.status' || event.type === 'engine.status') {
      changes += 1;
      void ask();
    }
  });
  void ask();
};
