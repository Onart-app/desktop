/**
 * The tray: the icon, the menu that is built fresh from `memory.status` each
 * time it opens, and the action behind every row. The decisions live in `tray-menu.ts` (what is
 * shown) and `quit.ts` (how the shell leaves); this file only joins them to the ports. What a restart or a stop has to say
 * is a page in the studio window (`window-owner.ts`): the start page while the backend starts, a page that says why when it
 * does not start or does not stop.
 */
import { copyName } from './app-identity.ts';
import { stopBackend } from './backend-stop.ts';
import { stopFailedPage, problemPage } from './notice-page.ts';
import { closeOtherCopy } from './other-copy.ts';
import { NO_WATCH } from './server-watch.ts';
import { ensureStudio, openServerLog } from './server-lifecycle.ts';
import { errorText } from './shell-log.ts';
import { startPage } from './start-page.ts';
import { buildTrayMenu } from './tray-menu.ts';
import { supportReport } from './tray-report.ts';
import { studioOrigin } from './guards.ts';

import type { ConfirmStop } from './busy-warning.ts';
import type { ShellPage, ShellPorts, TrayImage } from './ports.ts';
import type { Quit } from './quit.ts';
import type { LifecycleConfig } from './server-lifecycle.ts';
import type { ServerWatch } from './server-watch.ts';
import type { StartProblem } from './start-problem.ts';
import type { TrayActionId } from './tray-menu.ts';
import type { WindowOwner } from './window-owner.ts';

/** A menu action that opens the window on `query` (`memory=1`: the memory popover). */
const openOn = (open: (query?: string) => void, query: string) => (): void => {
  open(query);
};

/**
 * The tray picture for the taskbar's theme: the white O on a dark taskbar, the near-black one on a light
 * taskbar. The tray follows the system's taskbar theme, not the app's, so it is its own pick.
 */
export const trayImageFor = (taskbarIsDark: boolean): TrayImage =>
  taskbarIsDark ? 'dark' : 'light';

/** The ports the tray uses. */
export type TrayShellPorts = Pick<
  ShellPorts,
  'app' | 'launcher' | 'health' | 'logs' | 'log' | 'tray' | 'theme' | 'api' | 'loginItem' | 'clock'
>;

/** What the tray needs besides ports. */
export interface TrayDeps {
  readonly ports: TrayShellPorts;
  readonly config: LifecycleConfig;
  /** Shows and focuses the studio window; `query` (e.g. `memory=1`) opens the SPA on that route. */
  readonly openStudio: (query?: string) => void;
  /** The port the studio answers on now: the shell's endpoint, which every start and followed move updates. */
  readonly currentPort: () => number;
  /** Told when a restart finds the studio on another port than before (the shell's guards follow it). */
  readonly onPortChange: (port: number) => void;
  /** The quit machine «Вийти» goes through. */
  readonly quit: Quit;
  /** The backend's watch: a stop or restart from the tray pauses it, so a stop on purpose is never answered with a start. */
  readonly watch?: ServerWatch;
  /** The owner of the studio window: the start page and the pages that say why a restart or a stop failed go into it. */
  readonly owner: WindowOwner;
  /** The warning before the backend is stopped while work is in flight. */
  readonly confirm: ConfirmStop;
}

/** What the tray's restart and stop share, and what the menu reads. */
interface TrayState {
  /** A restart or a stop runs now. */
  working: boolean;
  /** A page of a failed restart or stop stands in the window. */
  problemShown: boolean;
}

/** Runs `act`; a failure is logged, never a crash of the shell. */
const attempt = (ports: TrayShellPorts, id: string, act: () => Promise<void> | void): void => {
  Promise.resolve()
    .then(act)
    .catch((error: unknown) => {
      ports.log.warn('tray-action-failed', { id, reason: errorText(error) });
    });
};

/** The problem of a start that met the other copy of Onart. */
type OtherCopy = Extract<StartProblem, { kind: 'other-copy' }>;

/**
 * The button of the other-copy page: asks the other copy to stop and starts again (`retry`); a refusal shows the page again with its
 * reason (`show`). It does nothing on a page that is not that one.
 */
const closeOtherAction =
  (
    ports: TrayShellPorts,
    other: OtherCopy | undefined,
    retry: () => Promise<void>,
    show: (next: OtherCopy) => void,
  ): (() => void) =>
  () => {
    const { clock } = ports;
    if (other === undefined || clock === undefined) return;
    attempt(ports, 'close-other', async () => {
      const answer = await closeOtherCopy(ports, clock);
      if (answer.kind === 'closed') await retry();
      else show({ ...other, refusal: answer.refusal });
    });
  };

/** One restart or stop at a time, and none once the quit began; the quit waits for it. */
const exclusiveOf =
  (state: TrayState, quit: Quit) =>
  (job: () => Promise<void>): Promise<void> => {
    if (state.working || quit.isQuitting()) return Promise.resolve();
    state.working = true;
    const run = job();
    quit.track(run);
    return run.finally(() => {
      state.working = false;
    });
  };

/** A restart or a stop of the backend, as the tray runs it. */
type Lifecycle = (action: 'stop' | 'restart') => Promise<void>;

/** The tray's restart and stop: one at a time, with the warning first, and the window saying what became of them. */
const makeLifecycle = (deps: TrayDeps, state: TrayState): Lifecycle => {
  const { ports, config, quit, owner, confirm, watch = NO_WATCH } = deps;
  const exclusive = exclusiveOf(state, quit);

  /** Says why a restart or a stop failed, in the window; the one page replaces the last one. */
  const problem = (page: ShellPage, retry: () => Promise<void>, other?: OtherCopy): void => {
    state.problemShown = true;
    owner.raise();
    void owner.showPage(page, {
      'close-other': closeOtherAction(ports, other, retry, (next) => {
        problem(problemPage(next), retry, next);
      }),
      retry: () => {
        attempt(ports, 'retry', retry);
      },
      'restart-backend': () => {
        attempt(ports, 'restart-backend', () => lifecycle('restart'));
      },
      log: () => {
        openServerLog(ports, config);
      },
    });
  };

  /** Starts the server (it is down, or already runs) and brings the studio back into the window. */
  const restart = async (): Promise<void> => {
    // The endpoint takes the port the studio is found on inside `ensureStudio`: the port the window shows is read before it.
    const shown = deps.currentPort();
    const covered = { page: false };
    const start = await ensureStudio(ports, config, () => {
      covered.page = true;
      owner.raise();
      void owner.showPage(startPage());
    });
    if (start.kind !== 'ready') {
      const { problem: found } = start;
      problem(
        problemPage(found),
        () => exclusive(restart),
        found.kind === 'other-copy' ? found : undefined,
      );
      return;
    }
    const moved = start.port !== shown;
    if (moved) deps.onPortChange(start.port);
    if (covered.page || moved || state.problemShown) await owner.loadStudio();
    state.problemShown = false;
    watch.resume(start.port);
  };

  /** Asks if work would be lost, stops the server, and for `restart` starts it again. */
  const stopOrRestart = async (action: 'stop' | 'restart'): Promise<void> => {
    // the tray is the user's own hand: its stop purges an anonymous session
    const outcome = await stopBackend(
      {
        launcher: ports.launcher,
        config,
        confirm,
        beforeDown: () => {
          watch.pause();
        },
      },
      action,
    ).catch((error: unknown) => {
      // A launcher that could not even run `down` stopped nothing: the watch keeps its eye on the server.
      watch.resume(deps.currentPort());
      throw error;
    });
    if (outcome === 'declined') return;
    if (outcome === 'failed' && action === 'stop') {
      // The server may still run: the watch answers its death again, and the window says the stop did not finish.
      watch.resume(deps.currentPort());
      problem(stopFailedPage(), () => lifecycle('stop'));
      return;
    }
    // A quit that began meanwhile stops the server itself; a restart must not bring it back.
    if (action === 'restart' && !quit.isQuitting()) await restart();
    else if (state.problemShown) {
      state.problemShown = false;
      await owner.loadStudio();
    }
  };

  const lifecycle: Lifecycle = (action) => exclusive(() => stopOrRestart(action));
  return lifecycle;
};

/**
 * Puts the icon in the tray. A click opens the studio; a right-click asks `memory.status`, builds
 * the menu and pops it up. «Перезапустити» and «Зупинити» run the launcher's `down` (and `up`)
 * one at a time and warn first when work is in flight.
 */
export const installTray = (deps: TrayDeps): void => {
  const { ports, openStudio, quit } = deps;
  const state: TrayState = { working: false, problemShown: false };
  const lifecycle = makeLifecycle(deps, state);

  /** One handler per row; a table, so a new row cannot be forgotten (the type is exhaustive). */
  const actions: Record<TrayActionId, () => Promise<void> | void> = {
    'open-studio': openStudio,
    'open-browser': () => ports.app.openExternal(studioOrigin(deps.currentPort())),
    // The memory rows only act; the window's own state (the popover) is the SPA's to show.
    'memory-info': () => undefined,
    // A part may have started since the menu was built: the server answers the refusal in the act's result, not a crash.
    'load-all': async () => {
      await ports.api.loadChosen();
    },
    'unload-all': async () => {
      await ports.api.unloadAll();
    },
    // Shows the window on `?memory=1`; the SPA opens the memory popover on that route.
    'open-memory': openOn(openStudio, 'memory=1'),
    'restart-backend': () => lifecycle('restart'),
    'stop-backend': () => lifecycle('stop'),
    'support-report': () => supportReport(ports, deps.config.dataDir, deps.owner.ask),
    'toggle-autostart': () => {
      ports.loginItem?.setEnabled(!ports.loginItem.isEnabled());
    },
    quit: () => quit.request(),
  };

  const showMenu = async (): Promise<void> => {
    const memory = await ports.api.memory();
    ports.tray.popUpMenu(
      buildTrayMenu({
        memory,
        autostart: ports.loginItem?.isEnabled(),
        working: state.working,
      }),
      (id) => {
        // A failed action (no browser, a refused load or unload, a launcher that cannot start) is
        // not a crash of the shell; it leaves a line in the log.
        attempt(ports, id, actions[id]);
      },
    );
  };

  ports.tray.create(
    copyName(),
    {
      onOpen: openStudio,
      onContextMenu: () => {
        void showMenu();
      },
    },
    trayImageFor(ports.theme.taskbarIsDark()),
  );
  // A light taskbar and a dark one need different pictures; the user can switch the system theme while the app runs.
  ports.theme.onChange(() => {
    ports.tray.setImage(trayImageFor(ports.theme.taskbarIsDark()));
  });
};
