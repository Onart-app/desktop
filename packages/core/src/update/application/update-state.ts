import { UPDATE_ACT_IDLE } from '@onart/contracts';

import { NOTHING_KNOWN, settled, verdictOf } from '../domain/verdict.ts';

import type { Verdict } from '../domain/verdict.ts';
import type { ReleaseFeed } from './ports.ts';
import type { Clock, Timers } from '../../system/index.ts';
import type { UpdateAct, UpdateStatus } from '@onart/contracts';

/** How long after a check ends the next one runs by itself. */
export const UPDATE_CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

/** What {@link makeUpdateState} needs. */
export interface UpdateStateDeps {
  readonly feed: ReleaseFeed;
  /** The running version, the app's own. */
  readonly running: string;
  /** The repository now, read at each check (the setting is live). */
  readonly repo: () => string;
  readonly clock: Clock;
  readonly timers: Timers;
  /** Told after each change of the status (a check began or ended, or the act moved); the server publishes it. It must not throw. */
  readonly changed: (status: UpdateStatus) => void;
  /** Where the installing act stands now; absent, it is at rest. */
  readonly act?: (() => UpdateAct) | undefined;
}

/** The studio's knowledge of newer releases: one state, checked at start, daily and on demand. */
export interface UpdateState {
  /** The state as it stands. */
  status(): UpdateStatus;
  /** Checks now and answers the status after it; a check already running is joined, never doubled. Never rejects. */
  check(): Promise<UpdateStatus>;
  /** The repository changed: what was known of the old one is dropped and the new one is asked. */
  sourceChanged(): void;
  /** The act moved: the status as it stands now is told to `changed`. */
  actMoved(): void;
  /** Runs the first check in the background and arms the daily one. */
  start(): void;
  /** Ends the daily check and waits for the one that runs. */
  stop(): Promise<void>;
}

/**
 * The daily rhythm: `check` now, then a day after each check has ended, until stopped. `stop` ends the timer and waits for the check that runs.
 */
const makeDaily = (check: () => Promise<unknown>, timers: Timers) => {
  let cancel: (() => void) | undefined;
  let loop: Promise<unknown> = Promise.resolve();
  let stopped = false;
  const arm = (): void => {
    loop = check().then(() => {
      if (!stopped) {
        cancel = timers.after(UPDATE_CHECK_EVERY_MS, arm);
      }
    });
  };
  return {
    start: arm,
    stop: async (): Promise<void> => {
      stopped = true;
      cancel?.();
      await loop;
    },
  };
};

/**
 * Builds the update state. A check asks the feed once and keeps what it learned: a newer release stands only with both its files
 * (`newerRelease`), a feed that cannot be reached keeps the last good answer and its time (the studio is offline, not wrong), and a
 * repository that answers «not found» reads so. A change of the repository drops the old knowledge and asks again, and the answer of
 * a check that began before the change is never taken for the new source's.
 */
export const makeUpdateState = (deps: UpdateStateDeps): UpdateState => {
  let known = NOTHING_KNOWN;
  let checking = false;
  let inflight: Promise<UpdateStatus> | undefined;
  let source = 0;
  let stopped = false;

  const status = (): UpdateStatus => ({
    running: deps.running,
    repo: deps.repo(),
    checking,
    ...known,
    act: deps.act?.() ?? UPDATE_ACT_IDLE,
  });
  // a stopped state tells no one: the bus it publishes to may be closed with the database
  const announce = (): void => {
    if (!stopped) {
      deps.changed(status());
    }
  };

  const ask = async (): Promise<Verdict> => {
    try {
      return verdictOf(await deps.feed.latest({ repo: deps.repo() }), deps.running);
    } catch {
      // a feed that breaks its promise is an unreachable one: the status says offline and the next check asks again
      return { kind: 'problem', problem: 'offline', keep: true };
    }
  };

  /** Asks until an answer belongs to the source now in force (a change meanwhile makes the answer stale and the check asks again). */
  const run = async (): Promise<UpdateStatus> => {
    checking = true;
    announce();
    for (;;) {
      const before = source;
      const verdict = await ask();
      if (before === source) {
        known = settled(known, verdict, deps.clock.now().toISOString());
        break;
      }
      if (stopped) {
        break;
      }
    }
    checking = false;
    inflight = undefined;
    announce();
    return status();
  };

  const check = (): Promise<UpdateStatus> => {
    inflight ??= run();
    return inflight;
  };
  const daily = makeDaily(check, deps.timers);

  return {
    status,
    check,
    sourceChanged: () => {
      source += 1;
      known = NOTHING_KNOWN;
      if (stopped) {
        return;
      }
      if (inflight === undefined) {
        void check();
      } else {
        announce();
      }
    },
    actMoved: announce,
    start: daily.start,
    stop: async () => {
      stopped = true;
      await Promise.all([daily.stop(), inflight]);
    },
  };
};
