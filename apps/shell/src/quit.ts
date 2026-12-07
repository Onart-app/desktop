/**
 * The orderly quit Every way out of the
 * shell goes through here: `before-quit` is always prevented, the launcher's `down` runs to its end
 * (its own grace is 45 s, then it kills the recorded PID), and only then `app.exit`. Windows'
 * `query-session-end` starts the `down` at logoff or shutdown, because libuv gives the detached
 * server no signal then. Everything goes through ports; no Electron.
 */
import { launcherArgs, leadDownArgs } from './server-lifecycle.ts';
import { errorText } from './shell-log.ts';
import { words } from './speech.ts';

import type { ConfirmStop } from './busy-warning.ts';
import type { LifecycleConfig } from './server-lifecycle.ts';
import type {
  AppPort,
  LauncherRunnerPort,
  Leftover,
  LeftoversPort,
  ShellRecordPort,
  TrayPort,
} from './ports.ts';
import type { ShellLog } from './shell-log.ts';

/**
 * Whether «Вийти» also stops the server (it does, with a
 * warning when a job runs or waits). If the user answers «leave it for the agents», this is the one
 * line that flips: `false` makes a quit leave the server running.
 */
export const QUIT_STOPS_SERVER = true;

/**
 * How long the shell waits for `down`: the launcher's stop grace (45 s), its 5 s wait after a kill, up to six PowerShell
 * process queries at the launcher's `down` limit (`KILL_TIMEOUT_MS`, 10 s, `packages/infra` `powershell.ts`: 60 s) and a margin.
 * It used to be 55 s while one call could take 45 s, so the runner could end the launcher mid-kill. The runner ends the launcher
 * child after this; the shell leaves either way.
 */
export const DOWN_TIMEOUT_MS = 120_000;

/** How long the launcher's `reap` may take: it ends up to five processes by their records, each in its own PowerShell call. */
const REAP_TIMEOUT_MS = 60_000;

/** What the user chose on the page that says something of ours still runs: stop again, or leave and let it run. */
export type LeftoverChoice = 'retry' | 'exit';

/** How a quit that left something running tells the user: a page in the window with the two choices. */
export interface LeftoverReport {
  /** Shows what still runs and resolves with the user's choice. */
  show(left: readonly Leftover[]): Promise<LeftoverChoice>;
  /** Brings that page to the front again (the tray's «Вийти» pressed while it waits). */
  raise(): void;
}

/** The ports a quit uses. */
export interface QuitPorts {
  readonly app: AppPort;
  readonly launcher: LauncherRunnerPort;
  readonly tray: TrayPort;
  /** The shell's own log: the quit and the end of the server's `down` are written to it. */
  readonly log: ShellLog;
  /** The shell's record for the studio's RAM figures: written `null` once the server is down, just before the exit. */
  readonly shellRecord?: ShellRecordPort | undefined;
  /** The check of what of ours still runs after the stop; absent: the quit checks nothing. */
  readonly leftovers?: LeftoversPort | undefined;
  /** How a quit that left something running tells the user; absent: it exits and the log says what stays. */
  readonly report?: LeftoverReport | undefined;
}

/** A running quit machine. */
export interface Quit {
  /**
   * «Вийти»: warns when a job would be lost, then leaves (stopping the server if the policy says so). The user's own quit
   * (the default) stops it even while an anonymous session lives, which purges it; `{ lead: false }` (an agent's quit of his
   * window, the restart after a shell change) leaves a studio holding a session running.
   */
  request(options?: { readonly lead?: boolean }): Promise<void>;
  /**
   * The update's hand-over: stops the studio as an agent's quit does (an anonymous session is never purged), looks that nothing of ours
   * still runs, runs `start` (it starts the installer, and answers whether it did) and exits, the `down` once. A stop that leaves
   * something running, which the user then chooses to leave, exits with no installer started. Does nothing while the shell is
   * already on its way out. `declined` runs, before the exit, when no installer was started (a stop left unfinished, or an installer
   * that did not start): the update is then not under way, and what was written for it is withdrawn.
   */
  handOver(start: () => Promise<boolean>, declined?: () => Promise<void>): Promise<void>;
  /** Windows asked whether the session may end: starts `down`, never exits (the logoff may be vetoed). */
  sessionEnding(): void;
  /** Hands over a stop, a restart or the watch's recovery in flight; a quit waits for every one before its own `down`. */
  track(action: Promise<unknown>): void;
  /** Whether the shell is on its way out; the window then closes for real instead of hiding. */
  isQuitting(): boolean;
}

/** What is left, as a log field. */
const kinds = (left: readonly Leftover[]): string => left.map((one) => one.kind).join(', ');

/** No warning: the quit of a shell that asks nothing (an app instance never stops the studio). */
const NO_WARNING: ConfirmStop = () => Promise.resolve(true);

/** The launcher's `down`; a failed or hung one must not keep the shell alive: the server is detached anyway. */
const runDown = (ports: QuitPorts, config: LifecycleConfig, lead: boolean): Promise<unknown> =>
  ports.launcher
    .run('down', lead ? leadDownArgs(config) : launcherArgs(config), DOWN_TIMEOUT_MS)
    .catch(() => undefined);

/**
 * The stop and its check: `down` (`started` when one is already under way), then what of ours still runs by the records; that is
 * ended by the launcher's `reap` (a launcher that fails leaves it to the look after) and looked at again. Only the user's own quit
 * checks: an agent's quit leaves a studio that holds an anonymous session on purpose.
 */
const stopAndCheck = async (
  ports: QuitPorts,
  config: LifecycleConfig,
  stop: { readonly lead: boolean; readonly check: boolean },
  started?: Promise<unknown>,
): Promise<readonly Leftover[]> => {
  await (started ?? runDown(ports, config, stop.lead));
  if (!stop.check || ports.leftovers === undefined) return [];
  const found = await ports.leftovers.find();
  if (found.length === 0) return found;
  ports.log.warn('quit-left-running', { what: kinds(found) });
  await ports.launcher.run('reap', launcherArgs(config), REAP_TIMEOUT_MS).catch(() => undefined);
  return ports.leftovers.find();
};

/**
 * Stops the server, and while something of ours still runs asks the user (`ports.report`): stop again, or leave it running.
 * `waiting` is told when the page waits for the choice. Answers whether nothing of ours is left running. `check` asks for the look
 * at what is left (the user's own stop always does; the update's hand-over does too, as an installer must not meet a running app).
 */
const stopServer = async (
  ports: QuitPorts,
  config: LifecycleConfig,
  stop: {
    readonly lead: boolean;
    readonly check: boolean;
    readonly started: Promise<unknown> | undefined;
  },
  waiting: (waiting: boolean) => void,
): Promise<boolean> => {
  let left = await stopAndCheck(ports, config, stop, stop.started);
  while (left.length > 0) {
    ports.log.warn('quit-left-running-after-reap', { what: kinds(left) });
    if (ports.report === undefined) return false;
    waiting(true);
    ports.tray.setToolTip(words().quit.left);
    const choice = await ports.report.show(left);
    waiting(false);
    ports.log.info('quit-left-choice', { choice });
    if (choice === 'exit') return false;
    ports.tray.setToolTip(words().quit.stopping);
    left = await stopAndCheck(ports, config, stop);
  }
  return true;
};

/**
 * Takes over `before-quit` and returns the quit machine. `stopsServer` is {@link QUIT_STOPS_SERVER}
 * unless a test says otherwise. `confirm` is the warning before a quit that stops the server (the busy question, asked in the
 * window); without one the quit goes ahead at once. After the user's own stop the shell checks that nothing of ours still runs
 * (`ports.leftovers`): what does is ended by the launcher's `reap`, and what still runs after that is told to the user through
 * `ports.report`, who stops again or leaves it (the shell then exits and the log says what stays). Install it once the studio
 * window is up, so a start that failed still quits plainly.
 */
export const installQuit = (
  ports: QuitPorts,
  config: LifecycleConfig,
  stopsServer: boolean = QUIT_STOPS_SERVER,
  confirm: ConfirmStop = NO_WARNING,
): Quit => {
  let leaving = false;
  let reporting = false;
  let sessionDown: Promise<unknown> | undefined;
  let inFlight: Promise<unknown> = Promise.resolve();

  const down = (lead: boolean): Promise<unknown> => runDown(ports, config, lead);

  /**
   * The way out. `handOver` is the update's installer: it runs once everything of ours is stopped and the tray is gone, and only when
   * the stop left nothing running; a stop the user chose to leave unfinished exits as a quit does, with no installer started.
   */
  const leave = async (
    lead: boolean,
    handOver?: () => Promise<boolean>,
    declined?: () => Promise<void>,
  ): Promise<void> => {
    if (leaving) return;
    leaving = true;
    ports.log.info('quit', { stopsServer, lead, update: handOver !== undefined });
    ports.tray.setToolTip(words().quit.stopping);
    // A restart still starting the server must end first, or its `up` would outlive this `down`.
    await inFlight;
    let clean = true;
    if (stopsServer) {
      clean = await stopServer(
        ports,
        config,
        { lead, check: lead || handOver !== undefined, started: sessionDown },
        (waiting) => {
          reporting = waiting;
        },
      );
    }
    await ports.shellRecord?.clear().catch((error: unknown) => {
      ports.log.warn('shell-record-clear-failed', { reason: errorText(error) });
    });
    ports.tray.dispose();
    if (handOver !== undefined) {
      // an installer that cannot be started leaves the old version in place: the next start of the app runs it as before
      const started = clean && (await handOver().catch(() => false));
      if (!started) {
        if (clean) ports.log.error('hand-over-failed');
        await declined?.().catch((error: unknown) => {
          ports.log.warn('hand-over-withdraw-failed', { reason: errorText(error) });
        });
      }
    }
    ports.log.info('exit', { code: 0 });
    ports.app.exit(0);
  };

  ports.app.onBeforeQuit((prevent) => {
    prevent();
    void leave(true); // the app's own quit: the user's, or Windows'
  });

  return {
    request: async (options) => {
      if (leaving) {
        if (reporting) ports.report?.raise();
        return;
      }
      if (stopsServer && !(await confirm('quit'))) return;
      await leave(options?.lead !== false);
    },
    handOver: (start, declined) => leave(false, start, declined),
    sessionEnding: () => {
      // Logoff and shutdown end every process anyway; a graceful stop is a courtesy to the
      // database, so it runs whatever the policy says. No exit and no preventDefault: the
      // session may still be vetoed by another program, and then the tray can restart the server.
      ports.log.info('session-ending');
      sessionDown ??= down(true).finally(() => {
        sessionDown = undefined;
      });
    },
    track: (action) => {
      const settled = action.then(
        () => undefined,
        () => undefined,
      );
      // Several may be in flight (a tray restart and the watch's recovery): the quit waits for all of them.
      inFlight = Promise.all([inFlight, settled]).then(() => undefined);
    },
    // while the page waits for the user's choice the window hides to the tray as usual: a close must not leave a shell with no window
    isQuitting: () => leaving && !reporting,
  };
};
