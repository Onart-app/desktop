import { DOOR_REFUSAL } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';

import type { UpdateWork } from './ports.ts';
import type { ShutdownReason, UpdateAct } from '@onart/contracts';

/** The door that keeps new work out of a studio an update, or another copy of Onart, is about to stop. */
export interface UpdateGate {
  /**
   * Runs `work` (a submit, a helper call, a frame put into the anonymous session) unless an update is installing, and counts it
   * until it settles: work accepted just before the gate closed is still seen by the act's look at what holds the studio.
   * @throws {AppError} `CONFLICT` (`updating`) while the act copies or has handed the studio over.
   */
  guard<T>(work: () => Promise<T>): Promise<T>;
  /** How many guarded calls have been let in and not yet settled. */
  inFlight(): number;
  /** Tells the gate where the act stands: it is closed from the first byte of the copy to the process's exit, and open again once the act fails or is cancelled. */
  follow(act: UpdateAct): void;
  /** Gives the gate the reading of what holds the studio, the one the act waits by; a stop another copy asks is judged by it. */
  readWork(work: UpdateWork): void;
  /**
   * Makes way for another copy of Onart: the gate closes for good (the studio stops next) and {@link UpdateGate.madeWay} says why.
   * @throws {AppError} `CONFLICT` (`busy`, the holds in `details.holds`) while anything holds the studio: nothing is stopped then.
   */
  makeWay(reason: ShutdownReason): Promise<void>;
  /** Why the studio is making way, or undefined while it is not. */
  madeWay(): ShutdownReason | undefined;
}

/** Builds the gate, open. */
export const makeUpdateGate = (): UpdateGate => {
  let closedByAct = false;
  let way: ShutdownReason | undefined;
  let work: UpdateWork | undefined;
  let flying = 0;
  return {
    guard: (call) => {
      if (closedByAct || way !== undefined) {
        return Promise.reject(
          conflictRefusal(
            DOOR_REFUSAL.updating,
            'An update is installing: no new work is taken until the new version starts',
          ),
        );
      }
      flying += 1;
      return Promise.try(call).finally(() => {
        flying -= 1;
      });
    },
    inFlight: () => flying,
    follow: (act) => {
      closedByAct = act.state === 'copying' || act.state === 'stopping';
    },
    readWork: (reading) => {
      work = reading;
    },
    makeWay: async (reason) => {
      if (way !== undefined) {
        return;
      }
      const holds = (await work?.holds()) ?? [];
      if (holds.length > 0 || flying > 0) {
        throw conflictRefusal(
          'busy',
          'The studio is at work: another copy of it may stop it when it rests',
          {
            holds,
          },
        );
      }
      way = reason;
    },
    madeWay: () => way,
  };
};
