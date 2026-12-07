/**
 * The backend's watch: the studio window stays on a server that can die (an unclosed FileHandle once stopped it and
 * the user was left before an empty tab). Every {@link WATCH_POLL_MS} the watch asks `/health`; two misses in a row and the
 * record of the run still lying in `<data>/run` whose process is gone (a stop removes the record only after the process exited, a
 * crash leaves both; while the recorded process lives a stop is under way or the server hangs) mean the server died. The shell
 * then starts it again up to {@link RETRY_PAUSES_MS}.length times with growing pauses, the window showing the start page meanwhile.
 * A studio that moved its port while it ran is not a death: the run record names the new port, which the watch takes ({@link ServerWatchDeps.follow}).
 * A problem that waiting cannot change (another program holds the port, a server of another build, a database newer than the
 * app) stops the retries at once and is worded as the start's own page is. When the death comes within {@link QUICK_FAILURE_MS} of
 * a start the shell made itself, or the retries run out, the window shows {@link crashPage}: the end of the server's log and the
 * buttons «Спробувати знову» (one more start) and «Відкрити журнал». A server whose process lives and that stays silent for longer
 * than the launcher's stop grace ({@link HANG_AFTER_MS}) is a hung one: the window shows {@link hangPage}, with a button that stops
 * it (the launcher's `down` ends in a kill of the recorded process) and starts it again; nothing is stopped without the press, and
 * the studio comes back by itself when `/health` answers again. Never an empty window, and never another window. A stop on purpose
 * is never restarted: a quit and the tray's stop {@link ServerWatch.pause} the watch (the tray's restart resumes it once the server
 * is back), a data-folder switch pauses it while the server changes folder (its run record moves with it) and resumes it when the
 * switch ends, the Windows session's end pauses it, and a stop from outside leaves no record in the end. A
 * recovery is handed to {@link Quit.track}, so a quit waits for it and stops the server it started. All through ports; time is the
 * clock port's.
 */
import { stopBackend } from './backend-stop.ts';
import { crashPage, crashReason, hangPage } from './crash-page.ts';
import { problemPage } from './notice-page.ts';
import { closeOtherCopy } from './other-copy.ts';
import { DOWN_TIMEOUT_MS } from './quit.ts';
import { ensureStudio, openServerLog, serverConsoleLog } from './server-lifecycle.ts';
import { startPage } from './start-page.ts';
import { livePort } from './studio-endpoint.ts';

import type { ConfirmStop } from './busy-warning.ts';
import type { PortFollow } from './live-port.ts';
import type { ClockPort, RecordState, ShellPorts } from './ports.ts';
import type { Quit } from './quit.ts';
import type { LifecycleConfig } from './server-lifecycle.ts';
import type { StartProblem } from './start-problem.ts';
import type { PageActions, WindowOwner } from './window-owner.ts';

/** How often `/health` is asked. */
export const WATCH_POLL_MS = 5000;

/** Consecutive polls without an answer that make a death (one miss may be a busy moment). */
export const WATCH_MISSES = 2;

/** The pause before each restart attempt: 2 s, 5 s, 15 s. */
export const RETRY_PAUSES_MS: readonly number[] = [2000, 5000, 15_000];

/** A death this soon after a start the shell made is a loop, not a one-off: no more retries, the page at once. */
export const QUICK_FAILURE_MS = 60_000;

/** A server whose process lives and that does not answer for this long is hung: longer than the launcher's whole stop. */
export const HANG_AFTER_MS = DOWN_TIMEOUT_MS + WATCH_POLL_MS;

/** The problems that another start would meet again: the retries stop at once and the page says it. */
const DETERMINISTIC: ReadonlySet<StartProblem['kind']> = new Set([
  'port-held',
  'port-answers',
  'build-mismatch',
  'database-newer',
  'migration-failed',
  'other-copy',
]);

/** The ports the watch uses. */
export type WatchPorts = Pick<
  ShellPorts,
  'api' | 'app' | 'health' | 'launcher' | 'logs' | 'log' | 'record'
> & {
  readonly clock: ClockPort;
};

/** What the watch is made from. */
export interface ServerWatchDeps {
  readonly ports: WatchPorts;
  readonly config: LifecycleConfig;
  /** The owner of the studio window: the start page, the crash page and the hang page go into it. */
  readonly owner: WindowOwner;
  /** The quit machine; once the shell is leaving, the watch does nothing. */
  readonly quit: Quit;
  /** The warning before the backend is stopped for a restart. */
  readonly confirm: ConfirmStop;
  /** The server is back on `port` (maybe another one): the caller loads the studio into the window again. */
  readonly onRecovered: (port: number) => void;
  /**
   * Tells whether the studio moved its port while it ran: a poll that gets no answer asks it before it counts a miss. Absent: the
   * studio is taken to stay where it is.
   */
  readonly follow?: PortFollow | undefined;
  /** The studio answers on another port than the one the window shows: the caller loads the studio there. */
  readonly onMoved?: ((port: number) => void) | undefined;
}

/** The watch's switches. */
export interface ServerWatch {
  /** The server is about to be stopped on purpose (tray stop or restart) or to change data folder: do not restart it. */
  pause(): void;
  /**
   * The server is meant to run again, on `port` (the tray's restart brought it back): watch it. A window that was showing the
   * crash page or the hang page is told the server is back ({@link ServerWatchDeps.onRecovered}).
   */
  resume(port: number): void;
  /** Stops the polling for good. */
  dispose(): void;
}

/** A watch that does nothing, for code paths that have none (tests of the tray and the data folder). */
export const NO_WATCH: ServerWatch = {
  pause: () => undefined,
  resume: () => undefined,
  dispose: () => undefined,
};

/** What the watch remembers between polls. */
interface WatchState {
  paused: boolean;
  /** One job (a poll, the retries, a button) at a time. */
  working: boolean;
  /** Polls without an answer in a row. */
  misses: number;
  /** When the shell last started the server itself (clock time); undefined until it has. */
  lastRestart: number | undefined;
  /** The window shows the crash page. */
  failedPage: boolean;
  /** The window shows the hang page. */
  hung: boolean;
  /** When the recorded process began to be silent (clock time) while it lived; undefined while it answers. */
  silentSince: number | undefined;
  /** Why the last start in a recovery failed. */
  lastProblem: StartProblem | undefined;
}

/** A job the watch runs one at a time. */
type Exclusive = (job: () => Promise<void>) => Promise<void>;

/** What the window shows for the watch. */
interface Pages {
  /** The start page, while a start is under way. */
  readonly start: () => void;
  /** Why the server is down: the problem the last start met, else the end of the server's log. */
  readonly failure: () => Promise<void>;
  /** The server lives and does not answer. */
  readonly hang: () => void;
}

/** The retries and the buttons: what happens once the server is known to be dead or hung. All are {@link Quit.track}ed. */
interface Recovery {
  /** The retries after a death; ends in the studio back or in the crash page. */
  readonly recover: () => Promise<void>;
  /** The button «Спробувати знову»: one more start now. */
  readonly retry: () => Promise<void>;
  /** The button «Перезапустити бекенд»: the warning, a stop, a start. */
  readonly restart: () => Promise<void>;
  /** The button that closes the other copy of Onart: asked to stop, then a start; a refusal is said on the page. */
  readonly closeOther: () => Promise<void>;
}

/** The pages in the owner's window; `actions` are their buttons (read when a page is shown, so they may be made after this). */
const makePages = (
  { ports, config, owner }: ServerWatchDeps,
  state: WatchState,
  actions: () => PageActions,
): Pages => ({
  start: () => {
    void owner.showPage(startPage());
  },
  failure: async () => {
    const { lastProblem } = state;
    ports.log.error('backend-down', {
      retried: state.lastRestart !== undefined,
      ...(lastProblem === undefined ? {} : { problem: lastProblem.kind }),
    });
    state.failedPage = true;
    state.hung = false;
    if (lastProblem !== undefined && DETERMINISTIC.has(lastProblem.kind)) {
      void owner.showPage(problemPage(lastProblem), actions());
    } else {
      const tail = await ports.logs.tail(serverConsoleLog(config.dataDir));
      void owner.showPage(crashPage(crashReason(tail)), actions());
    }
    owner.raise();
  },
  hang: () => {
    ports.log.warn('backend-hung', { silentMs: HANG_AFTER_MS });
    state.hung = true;
    void owner.showPage(hangPage(), actions());
    owner.raise();
  },
});

const makeRecovery = (deps: ServerWatchDeps, state: WatchState, pages: Pages): Recovery => {
  const { ports, config, quit, onRecovered } = deps;
  const { clock } = ports;
  /** Whether the death should still be answered: not paused, not leaving. */
  const wanted = (): boolean => !state.paused && !quit.isQuitting();

  /** One start through the lifecycle; true when the server answers again. */
  const startAgain = async (): Promise<boolean> => {
    const start = await ensureStudio(ports, config, () => undefined).catch(() => undefined);
    state.lastProblem = start?.kind === 'problem' ? start.problem : undefined;
    if (start?.kind !== 'ready') return false;
    state.lastRestart = clock.now();
    state.misses = 0;
    state.failedPage = false;
    state.hung = false;
    state.silentSince = undefined;
    ports.log.info('backend-restarted', { port: start.port });
    // A quit that began during the start stops this server itself (it waits for the recovery, then runs `down`): no page for it.
    if (!quit.isQuitting()) onRecovered(start.port);
    return true;
  };

  /** The death comes soon after a start the shell made itself: a loop, no more retries. */
  const quick = (): boolean =>
    state.lastRestart !== undefined && clock.now() - state.lastRestart < QUICK_FAILURE_MS;

  /** The start page, then a start after each pause: `back` (up again), `aborted` (a stop on purpose came) or `failed`. */
  const retries = async (): Promise<'back' | 'aborted' | 'failed'> => {
    pages.start();
    for (const pause of RETRY_PAUSES_MS) {
      await clock.sleep(pause);
      if (!wanted()) return 'aborted';
      if (await startAgain()) return 'back';
      if (state.lastProblem !== undefined && DETERMINISTIC.has(state.lastProblem.kind)) {
        return 'failed';
      }
    }
    return 'failed';
  };

  /** Hands the recovery to the quit machine, so a quit waits for it and then stops the server it started. */
  const tracked = (job: Promise<void>): Promise<void> => {
    quit.track(job);
    return job;
  };

  return {
    recover: () =>
      tracked(
        (async () => {
          state.lastProblem = undefined;
          const outcome = quick() ? 'failed' : await retries();
          if (outcome === 'failed' && wanted()) await pages.failure();
        })(),
      ),
    retry: () =>
      tracked(
        (async () => {
          pages.start();
          if (!(await startAgain()) && wanted()) await pages.failure();
        })(),
      ),
    closeOther: () =>
      tracked(
        (async () => {
          const { lastProblem } = state;
          if (lastProblem?.kind !== 'other-copy') return;
          const answer = await closeOtherCopy(ports, clock);
          if (answer.kind === 'refused') {
            state.lastProblem = { ...lastProblem, refusal: answer.refusal };
            await pages.failure();
            return;
          }
          pages.start();
          if (!(await startAgain()) && wanted()) await pages.failure();
        })(),
      ),
    restart: () =>
      tracked(
        (async () => {
          const outcome = await stopBackend(
            { launcher: ports.launcher, config, confirm: deps.confirm },
            'restart',
          );
          if (outcome === 'declined') return;
          pages.start();
          if (!(await startAgain()) && wanted()) await pages.failure();
        })(),
      ),
  };
};

/** The buttons of the watch's pages: they work only on a page of the watch, and not while a stop on purpose or the quit is under way. */
const makeActions = (
  { ports, config, quit }: ServerWatchDeps,
  state: WatchState,
  exclusive: Exclusive,
  recovery: Recovery,
): PageActions => {
  const allowed = (): boolean =>
    (state.failedPage || state.hung) && !state.paused && !quit.isQuitting();
  return {
    retry: () => {
      if (allowed()) void exclusive(recovery.retry);
    },
    'restart-backend': () => {
      if (allowed()) void exclusive(recovery.restart);
    },
    'close-other': () => {
      if (allowed()) void exclusive(recovery.closeOther);
    },
    log: () => {
      openServerLog(ports, config);
    },
  };
};

/** The polling: one poll asks `/health` and answers a death or a hang. */
const makePoll = (
  { ports, config, quit, onRecovered, follow, onMoved }: ServerWatchDeps,
  state: WatchState,
  recovery: Recovery,
  pages: Pages,
): (() => Promise<void>) => {
  const { clock } = ports;

  /** Whether a death would be answered at all: not paused, not leaving, no page of the watch up. */
  const watching = (): boolean =>
    !state.paused && !quit.isQuitting() && !state.failedPage && !state.hung;

  /** Whether the studio answers: where it was, or (it moved its port live) where the run record names it now. */
  const answers = async (): Promise<boolean> => {
    if ((await ports.health.check()) !== undefined) return true;
    const moved = await follow?.moved();
    if (moved === undefined) return false;
    if ((await ports.health.check()) === undefined) return false;
    ports.log.info('backend-moved', { port: moved });
    onMoved?.(moved);
    return true;
  };

  /** A poll without an answer; true once {@link WATCH_MISSES} of them came in a row. */
  const sawDeath = async (): Promise<boolean> => {
    if (await answers()) {
      state.misses = 0;
      state.silentSince = undefined;
      return false;
    }
    state.misses += 1;
    if (state.misses < WATCH_MISSES) return false;
    state.misses = 0;
    return true;
  };

  /**
   * What the silence means. A stop on purpose from outside (`onart down`) closes the listener at once but removes the record only
   * after the process exited (seconds, with ComfyUI loaded): `alive`. A crash leaves the record with its process gone: `dead`.
   * Without a record port every death is a crash.
   */
  const recordState = async (): Promise<RecordState> => (await ports.record?.state()) ?? 'dead';

  /** The server is silent: retries when it is dead; while its process lives nothing is started, and a long silence is a hang. */
  const answerDeath = async (): Promise<void> => {
    const kind = await recordState();
    // A quit or a pause may have come while the record was read; the recovery is tracked in the same tick it starts.
    if (!watching()) return;
    if (kind === 'alive') {
      // Look again at the next poll, not after another full run of misses.
      state.misses = WATCH_MISSES - 1;
      state.silentSince ??= clock.now();
      if (clock.now() - state.silentSince >= HANG_AFTER_MS) pages.hang();
      return;
    }
    state.silentSince = undefined;
    if (kind === 'dead') await recovery.recover();
  };

  /** The hang page is up: the studio comes back by itself when `/health` answers again. */
  const hungAnswers = async (): Promise<void> => {
    if (state.paused || quit.isQuitting()) return;
    if ((await ports.health.check()) === undefined) return;
    state.hung = false;
    state.silentSince = undefined;
    state.misses = 0;
    ports.log.info('backend-answers-again', { port: livePort(config) });
    onRecovered(livePort(config));
  };

  return async () => {
    if (state.hung) {
      await hungAnswers();
      return;
    }
    if (!watching()) return;
    if (await sawDeath()) await answerDeath();
  };
};

/** Starts watching. The polling timer is the clock port's, so a test moves time itself. */
export const createServerWatch = (deps: ServerWatchDeps): ServerWatch => {
  const { ports, onRecovered } = deps;
  const { clock } = ports;
  const state: WatchState = {
    paused: false,
    working: false,
    misses: 0,
    lastRestart: undefined,
    failedPage: false,
    hung: false,
    silentSince: undefined,
    lastProblem: undefined,
  };

  /** Runs one job at a time; a job that throws never stops the watch. */
  const exclusive: Exclusive = async (job) => {
    if (state.working) return;
    state.working = true;
    try {
      await job();
    } catch (error) {
      ports.log.error('backend-watch-failed', { reason: String(error) });
    } finally {
      state.working = false;
    }
  };

  const pages = makePages(deps, state, () => actions);
  const recovery = makeRecovery(deps, state, pages);
  const actions = makeActions(deps, state, exclusive, recovery);
  const poll = makePoll(deps, state, recovery, pages);

  const stopPolling = clock.every(WATCH_POLL_MS, () => {
    void exclusive(poll);
  });

  return {
    pause: () => {
      state.paused = true;
    },
    resume: (port) => {
      state.paused = false;
      state.misses = 0;
      state.silentSince = undefined;
      state.lastRestart = clock.now();
      if (state.failedPage || state.hung) {
        state.failedPage = false;
        state.hung = false;
        onRecovered(port);
      }
    },
    dispose: stopPolling,
  };
};
