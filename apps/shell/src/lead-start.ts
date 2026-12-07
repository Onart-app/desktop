/**
 * The start-up window: the studio window is the window the user waits in. While the launcher brings the backend
 * up it shows the Onart intro on its start page (`start-page.ts`); it then holds there until the intro has ended AND the backend
 * answers, and the caller loads the studio into it. A start that fails shows why on a page in the same window, with the way on:
 * «Спробувати знову» runs the start again, «Перезапустити бекенд» (a server of another build, one that does not answer) stops it and
 * starts again, «Вийти» leaves. `run()` ends only when the studio is ready or the user left. Closing the window during the start
 * quits the app, and once the caller has armed the quit machine ({@link LeadStart.armQuit}) it hides to the tray instead.
 * Attaching to a backend that already runs shows no start page: the window opens then, and the SPA plays its own first-load intro.
 */
import { copyName } from './app-identity.ts';
import { agentArguments } from './agent-start.ts';
import { stopBackend } from './backend-stop.ts';
import { stopConfirmer } from './busy-warning.ts';
import { guardWindow, secureWebPreferences } from './guards.ts';
import { WINDOW_MIN_WIDTH } from './least-width.ts';
import { problemPage } from './notice-page.ts';
import { closeOtherCopy } from './other-copy.ts';
import { markPhase } from './phases.ts';
import { ensureStudio, openServerLog } from './server-lifecycle.ts';
import { WATCH_POLL_MS } from './server-watch.ts';
import { START_INTRO_HOLD_MS, startPage } from './start-page.ts';
import { previousInstaller, startInstaller } from './update-hand-over.ts';
import { lookBackground } from './look.ts';
import { createWindowOwner } from './window-owner.ts';

import type { SaveTally } from './downloads.ts';
import type { Origins } from './guards.ts';
import type { ShellLook } from './look.ts';
import type { ClockPort, ShellPorts, ShellWindow, WindowOptions } from './ports.ts';
import type { Quit } from './quit.ts';
import type { ShellConfig } from './shell.ts';
import type { StartProblem } from './start-problem.ts';
import type { PageActions, WindowOwner } from './window-owner.ts';

/**
 * The studio window can be made no smaller than its top bar needs (`least-width.ts`: its window buttons would be pushed out below
 * it), and no larger at first than the screen: a laptop's 1366 x 768 at 125 % scaling is only 1093 x 614 DIP.
 */
const MIN_WIDTH = WINDOW_MIN_WIDTH;
const MIN_HEIGHT = 480;
/** The size the first window asks for on a screen that holds it. */
const FIRST_WIDTH = 1440;
const FIRST_HEIGHT = 900;

/** The first window's size and minimum, kept inside the primary display's work area (no clamp where the shell has no screen port). */
const firstSize = (
  screen: ShellPorts['screen'],
): Pick<WindowOptions, 'width' | 'height' | 'minWidth' | 'minHeight'> => {
  const area = screen?.primaryWorkArea();
  if (area === undefined) {
    return { width: FIRST_WIDTH, height: FIRST_HEIGHT, minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT };
  }
  return {
    width: Math.min(FIRST_WIDTH, area.width),
    height: Math.min(FIRST_HEIGHT, area.height),
    minWidth: Math.min(MIN_WIDTH, area.width),
    minHeight: Math.min(MIN_HEIGHT, area.height),
  };
};

/** What a start ends in: the studio is up (and loads into the owner's window), or the shell is done (the user left). */
export type LeadStartResult =
  | {
      readonly kind: 'ready';
      /** The owner of the studio window. */
      readonly owner: WindowOwner;
      /** The port the studio answers on. */
      readonly port: number;
      /** True when the window showed the start page: the studio loads with `intro=played`. */
      readonly handoff: boolean;
    }
  | { readonly kind: 'failed' };

/** The start-up window's two moves. */
export interface LeadStart {
  /** Brings the studio up behind the window and resolves when the caller may load the studio into it (or the start is over). */
  run(): Promise<LeadStartResult>;
  /** The orderly quit now exists: from here on closing the window hides it to the tray. */
  armQuit(quit: Quit): void;
}

/** What the start-up shares between its steps. */
interface StartWait {
  /** The owner of the studio window: up from the start page on (or from the ready backend when there was no start page). */
  owner: WindowOwner | undefined;
  /** Undefined during the start: closing the window then quits the app instead of hiding it to the tray. */
  quit: Quit | undefined;
  /** When the start page finished loading (the clock's time), once it was shown. */
  painted: Promise<number> | undefined;
  /** The window shows the start page now. */
  startShown: boolean;
  /** The user closed the window during the start: the app is leaving. */
  leaving: boolean;
  /** Ends the wait on a start problem's page when the app is leaving. */
  ending: (() => void) | undefined;
}

/** The user's studio window: frameless with a minimum size, the preload and, on the dev shell, the agent flag. */
const openStudioWindow = (ports: ShellPorts, config: ShellConfig, look: ShellLook): ShellWindow =>
  ports.windows.create({
    title: copyName(),
    ...firstSize(ports.screen),
    frameless: true,
    backgroundColor: lookBackground(look.dark()),
    webPreferences: {
      ...secureWebPreferences(config.preloadPath),
      ...agentArguments(ports.agent, config.agent),
    },
  });

/**
 * Keeps the window on the start page until the intro has played its {@link START_INTRO_HOLD_MS}, counted from the page's
 * load (the animation starts a moment earlier, so the hold is never short). Nothing to wait for when the backend took
 * longer than that, or when the system asks for reduced motion (the page shows the still wordmark at once).
 */
const holdForIntro = async (
  clock: ClockPort,
  painted: Promise<number> | undefined,
  reducedMotion: boolean,
): Promise<void> => {
  const since = await painted;
  if (since === undefined || reducedMotion) return;
  const left = START_INTRO_HOLD_MS - (clock.now() - since);
  if (left > 0) await clock.sleep(left);
};

/** What {@link createLeadStart} is made from. */
export interface LeadStartDeps {
  readonly ports: ShellPorts;
  readonly config: ShellConfig;
  /** The origins the guards trust, read at each decision. */
  readonly trusted: () => Origins;
  /** The studio's origin now (the port can change). */
  readonly origin: () => string;
  /** The saves of the window in flight, which the warning before a restart counts. */
  readonly saves: SaveTally;
  /** The window's look: its ground at creation, and the page is told every change of it. */
  readonly look: ShellLook;
  /** Tells whether the studio moved its port while it ran (see {@link guardWindow}); absent: it stays where it is. */
  readonly moved?: () => Promise<number | undefined>;
}

/** The deps, the clock they must have, and what the steps of one start share. */
interface Start extends LeadStartDeps {
  readonly clock: ClockPort;
  readonly wait: StartWait;
}

/** Whether the user has left (read afresh: it changes while a step waits). */
const isLeaving = ({ wait }: Start): boolean => wait.leaving;

/** The user left: the wait on a page ends and the app quits. */
const leave = ({ wait, ports }: Start): void => {
  wait.leaving = true;
  wait.ending?.();
  ports.app.quit();
};

/** The guarded studio window: closing it quits until the quit machine exists, then hides it to the tray. */
const openWindow = (start: Start): WindowOwner => {
  const { ports, config, trusted, origin, moved, clock, wait } = start;
  const window = openStudioWindow(ports, config, start.look);
  start.look.attach(window);
  guardWindow(
    window,
    ports.app,
    trusted,
    moved === undefined
      ? undefined
      : {
          moved,
          reload: () => {
            if (wait.owner?.showing() === 'studio') void wait.owner.loadStudio();
          },
        },
  );
  window.onClose((prevent) => {
    if (wait.quit === undefined) {
      leave(start);
      return;
    }
    if (wait.quit.isQuitting()) return;
    prevent();
    window.hide();
  });
  const owner = createWindowOwner({
    window,
    log: ports.log,
    studio: {
      origin,
      hmr: config.hmr === true,
      health: ports.health,
      clock,
      retryMs: WATCH_POLL_MS,
    },
  });
  wait.owner = owner;
  markPhase(ports, config.launchedAt, 'window-created');
  return owner;
};

/** The launcher is about to run: the window opens on the start page (or goes back to it after a problem). */
const showStartPage = (start: Start): void => {
  const { wait, clock, ports, config } = start;
  const owner = wait.owner ?? openWindow(start);
  wait.startShown = true;
  wait.painted = owner.showPage(startPage()).then(() => {
    markPhase(ports, config.launchedAt, 'start-page-painted');
    return clock.now();
  });
};

/** The backend answered: hold on the start page until the intro has played, and hand the window over. */
const ready = async (start: Start, port: number): Promise<LeadStartResult> => {
  const { wait, clock, ports, config } = start;
  markPhase(ports, config.launchedAt, 'backend-healthy');
  // A start page was shown: the intro plays out first, then the studio loads in the same window.
  const handoff = wait.startShown;
  const owner = wait.owner ?? openWindow(start);
  if (handoff) {
    await holdForIntro(clock, wait.painted, ports.theme.prefersReducedMotion());
  }
  return wait.leaving ? { kind: 'failed' } : { kind: 'ready', owner, port, handoff };
};

/** «Перезапустити бекенд»: the warning, then `down`; whatever `down` says, the start runs again. */
const stopThenRetry = async (start: Start, owner: WindowOwner): Promise<'retry' | 'declined'> => {
  const { ports, config, saves } = start;
  const confirm = stopConfirmer({ api: ports.api, ask: owner.ask, saves });
  const outcome = await stopBackend({ launcher: ports.launcher, config, confirm }, 'restart');
  return outcome === 'declined' ? 'declined' : 'retry';
};

/** Shows why the start failed, in the window, and waits for the button: start again, or leave. */
const whatNext = async (start: Start, problem: StartProblem): Promise<'retry' | 'quit'> => {
  const { wait, ports, config } = start;
  const owner = wait.owner ?? openWindow(start);
  wait.startShown = false;
  // an update whose first start could not migrate kept the previous installer: the page offers to run it
  const previous =
    problem.kind === 'migration-failed'
      ? await previousInstaller(ports, config.dataDir)
      : undefined;
  return new Promise((resolve) => {
    let stopping = false;
    wait.ending = () => {
      resolve('quit');
    };
    const show = (shown: StartProblem): void => {
      void owner.showPage(
        problemPage(shown, { quit: true, wayBack: previous !== undefined }),
        actions,
      );
    };
    const actions: PageActions = {
      'close-other': () => {
        if (stopping || problem.kind !== 'other-copy') return;
        stopping = true;
        closeOtherCopy(ports, start.clock)
          .then((answer) => {
            // closed: the port is free and the start runs again; refused: the page says why, and the button stays
            if (answer.kind === 'closed') resolve('retry');
            else show({ ...problem, refusal: answer.refusal });
          })
          .catch((error: unknown) => {
            ports.log.warn('close-other-failed', { reason: String(error) });
            show({ ...problem, refusal: { kind: 'unanswered' } });
          })
          .finally(() => {
            stopping = false;
          });
      },
      'previous-version': () => {
        if (previous === undefined) return;
        void startInstaller(ports, previous).then((started) => {
          // the installer replaces the files this app runs from: it starts first, and this process leaves at once
          if (started) ports.app.exit(0);
        });
      },
      retry: () => {
        resolve('retry');
      },
      log: () => {
        openServerLog(ports, config);
      },
      quit: () => {
        resolve('quit');
      },
      'restart-backend': () => {
        if (stopping) return;
        stopping = true;
        stopThenRetry(start, owner)
          .then((answer) => {
            if (answer === 'retry') resolve('retry');
          })
          .catch((error: unknown) => {
            ports.log.warn('restart-backend-failed', { reason: String(error) });
            resolve('retry');
          })
          .finally(() => {
            stopping = false;
          });
      },
    };
    show(problem);
    owner.raise();
  });
};

const run = async (start: Start): Promise<LeadStartResult> => {
  const { ports, config, wait } = start;
  // Registered before the start: a second launch raises the window while the studio starts (or a problem's page).
  ports.app.onSecondInstance(() => {
    wait.owner?.raise();
  });
  for (;;) {
    const started = await ensureStudio(ports, config, () => {
      showStartPage(start);
    });
    if (isLeaving(start)) return { kind: 'failed' };
    if (started.kind === 'ready') return ready(start, started.port);
    ports.log.error('studio-start-failed', { problem: started.problem.kind });
    if ((await whatNext(start, started.problem)) === 'quit') {
      if (!isLeaving(start)) leave(start);
      return { kind: 'failed' };
    }
  }
};

/** Makes the start-up window's logic for one start. Needs the clock port. */
export const createLeadStart = (deps: LeadStartDeps): LeadStart => {
  const { clock } = deps.ports;
  if (clock === undefined) throw new Error('the shell needs the clock port');
  const start: Start = {
    ...deps,
    clock,
    wait: {
      owner: undefined,
      quit: undefined,
      painted: undefined,
      startShown: false,
      leaving: false,
      ending: undefined,
    },
  };
  return {
    run: () => run(start),
    armQuit: (quit) => {
      start.wait.quit = quit;
    },
  };
};
