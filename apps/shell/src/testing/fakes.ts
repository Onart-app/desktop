/**
 * Fakes for the shell's ports: they record what the logic did and let a test fire what Electron
 * would. Only test files import this file.
 */
import { fakeClock } from './fakes-clock.ts';
import { fakeFiles, fakeSavedFiles } from './fakes-folder.ts';
import { fakeLog } from './fakes-log.ts';
import { fakeApi, fakeDialogs, fakeTheme, fakeTray } from './fakes-tray.ts';
import { fakeWindow } from './fakes-window.ts';

import type { FakeClock } from './fakes-clock.ts';
import type { FakeFiles, FakeSavedFiles } from './fakes-folder.ts';
import type { FakeLog } from './fakes-log.ts';
import type { FakeApi, FakeDialogs, FakeTheme, FakeTray } from './fakes-tray.ts';
import type { FakeWindow } from './fakes-window.ts';
import type {
  AppPort,
  HealthPort,
  IpcCaller,
  IpcPort,
  LauncherRun,
  LauncherRunnerPort,
  Leftover,
  InstallerPort,
  LeftoversPort,
  LogTailPort,
  RunRecordPort,
  ShellPathName,
  ShellPorts,
  ShellRecordPort,
  WindowFactory,
} from '../ports.ts';
import type { Health } from '@onart/contracts';

/** A window factory that keeps the windows it made. */
export interface FakeWindows extends WindowFactory {
  readonly created: FakeWindow[];
  /** The URLs whose `loadURL` rejects in every window made from now on. */
  readonly failLoads: string[];
}

/** An `app` that records its calls in order, with an instance lock that can be taken. */
export interface FakeApp extends AppPort {
  /** Every call, in order: `setPath:userData`, `lock`, `ready`, ... */
  readonly log: string[];
  readonly paths: Map<ShellPathName, string>;
  /** URLs handed to the system browser. */
  readonly opened: string[];
  /** Paths Explorer was asked to show (`showItemInFolder`). */
  readonly revealed: string[];
  /** Files opened in the system's viewer (`openPath`). */
  readonly openedPaths: string[];
  /** Makes `openPath` reject, as a file with no viewer does. */
  openPathFails: boolean;
  lockAvailable: boolean;
  quitCalls: number;
  /** The codes `exit` was called with. */
  readonly exits: number[];
  /** How many times `relaunch` was called. */
  relaunches: number;
  openExternalFails: boolean;
  /** Every Chromium switch set, in order (`{name, value}`; value undefined for a bare switch). */
  readonly switches: { readonly name: string; readonly value: string | undefined }[];
  /** The permission decider the logic installed. */
  decide: ((permission: string, requestingUrl: string) => boolean) | undefined;
  /** Another instance started and exited. */
  startSecondInstance(): void;
  /** Electron's `before-quit`; true when the handler prevented the quit. */
  beforeQuit(): boolean;
}

/** The calls of the app that only leave a line in the log: the menu removed, the taskbar id set. */
const loggedOnly = (
  log: string[],
): Pick<AppPort, 'removeApplicationMenu' | 'setAppUserModelId'> => ({
  removeApplicationMenu: () => {
    log.push('removeMenu');
  },
  setAppUserModelId: (id) => {
    log.push(`appUserModelId:${id}`);
  },
});

/** A fresh {@link FakeApp}. */
export const fakeApp = (): FakeApp => {
  let secondInstance: (() => void) | undefined;
  let quitting: ((prevent: () => void) => void) | undefined;
  const log: string[] = [];
  const app: FakeApp = {
    log,
    paths: new Map(),
    opened: [],
    revealed: [],
    openedPaths: [],
    openPathFails: false,
    lockAvailable: true,
    quitCalls: 0,
    exits: [],
    relaunches: 0,
    openExternalFails: false,
    switches: [],
    decide: undefined,
    setPath: (name, path) => {
      app.log.push(`setPath:${name}`);
      app.paths.set(name, path);
    },
    requestSingleInstanceLock: () => {
      app.log.push('lock');
      return app.lockAvailable;
    },
    onSecondInstance: (handler) => {
      secondInstance = handler;
    },
    whenReady: () => {
      app.log.push('ready');
      return Promise.resolve();
    },
    quit: () => {
      app.quitCalls += 1;
    },
    onBeforeQuit: (handler) => {
      quitting = handler;
    },
    exit: (code) => {
      app.log.push('exit');
      app.exits.push(code);
    },
    relaunch: () => {
      app.log.push('relaunch');
      app.relaunches += 1;
    },
    beforeQuit: () => {
      let prevented = false;
      quitting?.(() => {
        prevented = true;
      });
      return prevented;
    },
    appendSwitch: (name, value) => {
      app.log.push(`switch:${name}`);
      app.switches.push({ name, value });
    },
    ...loggedOnly(log),
    openExternal: (url) => {
      app.opened.push(url);
      return app.openExternalFails ? Promise.reject(new Error('no browser')) : Promise.resolve();
    },
    showItemInFolder: (path) => {
      app.revealed.push(path);
    },
    openPath: (path) => {
      app.openedPaths.push(path);
      return app.openPathFails ? Promise.reject(new Error('no viewer')) : Promise.resolve();
    },
    setPermissionDecider: (decide) => {
      app.decide = decide;
    },
    startSecondInstance: () => {
      secondInstance?.();
    },
  };
  return app;
};

/** An `ipcMain` that keeps the handlers so a test can call them as a given sender. */
export interface FakeIpc extends IpcPort {
  /** The registered channel names, sorted. */
  channels(): string[];
  /** The file lists the page's drags were started with (`caller.startDrag`), in order. */
  readonly drags: (readonly string[])[];
  /** Makes `startDrag` throw, as Electron does when the drag cannot start. */
  dragFails: boolean;
  /** Calls `channel` as if a frame at `senderUrl` sent `args`. */
  invoke(channel: string, senderUrl: string | undefined, ...args: unknown[]): unknown;
}

/** A fresh {@link FakeIpc}. */
const fakeIpc = (): FakeIpc => {
  const handlers = new Map<string, (caller: IpcCaller, args: readonly unknown[]) => unknown>();
  const ipc: FakeIpc = {
    drags: [],
    dragFails: false,
    handle: (channel, handler) => {
      handlers.set(channel, handler);
    },
    handleSync: (channel, handler) => {
      handlers.set(channel, handler);
    },
    channels: () => [...handlers.keys()].sort(),
    invoke: (channel, senderUrl, ...args) => {
      const handler = handlers.get(channel);
      if (handler === undefined) throw new Error(`no handler for ${channel}`);
      return handler(
        {
          senderUrl,
          startDrag: (files) => {
            if (ipc.dragFails) throw new Error('drag failed');
            ipc.drags.push(files);
          },
        },
        args,
      );
    },
  };
  return ipc;
};

/** The build id the fake shell is built as, and the fake server answers with by default. */
export const FAKE_BUILD_ID = '0.0.0+test';

/** A `/health` answer of an Onart server. */
export const healthOf = (build: string = FAKE_BUILD_ID, pid = 4242): Health => ({
  ok: true,
  version: '0.0.0',
  build,
  pid,
});

/** A `/health` that answers what a test sets and counts its calls. */
export interface FakeHealth extends HealthPort {
  /** What `check` resolves; undefined = no Onart server. */
  answer: Health | undefined;
  checks: number;
}

/** A fresh {@link FakeHealth} with a server of the fake build running. */
export const fakeHealth = (): FakeHealth => {
  const health: FakeHealth = {
    answer: healthOf(),
    checks: 0,
    check: () => {
      health.checks += 1;
      return Promise.resolve(health.answer);
    },
  };
  return health;
};

/** The launcher runner: records each run and answers what a test sets. */
export interface FakeLauncher extends LauncherRunnerPort {
  readonly runs: { command: string; args: readonly string[]; timeoutMs: number }[];
  /** What each run resolves. */
  answer: LauncherRun;
  /** Runs inside `run`, before it answers: the test starts or breaks the fake server here. */
  onRun: (() => void) | undefined;
  /** When set, `run` answers only after this promise settles (a `down` that takes its time). */
  hold: Promise<unknown> | undefined;
  /** Makes every run reject, as a launcher that could not even start would. */
  rejects: boolean;
}

/** The launcher's stdout for a successful `up`. */
const RUNNING_STDOUT = `${JSON.stringify({ state: 'running', action: 'started', pid: 4242 })}\n`;

/** The launcher's stdout for a failed `up`. */
export const failedStdout = (code: string, message: string, details?: object): string =>
  `${JSON.stringify({ error: { code, message, details } })}\n`;

/** A fresh {@link FakeLauncher} whose `up` succeeds. */
export const fakeLauncher = (): FakeLauncher => {
  const launcher: FakeLauncher = {
    runs: [],
    answer: { exitCode: 0, stdout: RUNNING_STDOUT, stderr: '', timedOut: false },
    onRun: undefined,
    hold: undefined,
    rejects: false,
    run: async (command, args, timeoutMs) => {
      launcher.runs.push({ command, args, timeoutMs });
      launcher.onRun?.();
      if (launcher.hold !== undefined) await launcher.hold;
      if (launcher.rejects) throw new Error('launcher failed');
      return launcher.answer;
    },
  };
  return launcher;
};

/** A log reader that returns what a test sets and records the files asked for. */
export interface FakeLogs extends LogTailPort {
  text: string;
  readonly read: string[];
}

/** A fresh {@link FakeLogs}. */
export const fakeLogs = (): FakeLogs => {
  const logs: FakeLogs = {
    text: '',
    read: [],
    tail: (file) => {
      logs.read.push(file);
      return Promise.resolve(logs.text);
    },
  };
  return logs;
};

/**
 * The launcher's run record: there, with its process gone like a crashed server's, until a test removes it like a finished stop
 * (`exists = false`) or keeps the process alive like a stop under way (`alive = true`).
 */
export interface FakeRecord extends RunRecordPort {
  exists: boolean;
  alive: boolean;
  /**
   * The port the record names when a test moved the server live; undefined (the default) is a record that names the port the
   * shell already uses, so nothing is followed.
   */
  port: number | undefined;
}

/** A fresh {@link FakeRecord}. */
const fakeRecord = (): FakeRecord => {
  const record: FakeRecord = {
    exists: true,
    alive: false,
    port: undefined,
    livePort: () => Promise.resolve(record.exists && record.alive ? record.port : undefined),
    state: () => Promise.resolve(!record.exists ? 'absent' : record.alive ? 'alive' : 'dead'),
  };
  return record;
};

/** The shell's record for the studio's RAM figures: keeps what was asked of it, in order (`write`, `clear`). */
export interface FakeShellRecord extends ShellRecordPort {
  readonly calls: string[];
}

/** A fresh {@link FakeShellRecord}. */
const fakeShellRecord = (): FakeShellRecord => {
  const calls: string[] = [];
  return {
    calls,
    write: () => {
      calls.push('write');
      return Promise.resolve();
    },
    clear: () => {
      calls.push('clear');
      return Promise.resolve();
    },
  };
};

/** The installer's runner: records each start and fails when a test says the system could not start it. */
export interface FakeInstaller extends InstallerPort {
  readonly started: { readonly file: string; readonly args: readonly string[] }[];
  /** Makes `start` reject, as a system that cannot start the file would. */
  fails: boolean;
}

/** A fresh {@link FakeInstaller}. */
const fakeInstaller = (): FakeInstaller => {
  const installer: FakeInstaller = {
    started: [],
    fails: false,
    start: (file, args) => {
      installer.started.push({ file, args });
      return installer.fails ? Promise.reject(new Error('cannot start')) : Promise.resolve();
    },
  };
  return installer;
};

/** The check of what of ours still runs: each `find` answers the next of `sequence` (nothing once it is used up). */
export interface FakeLeftovers extends LeftoversPort {
  sequence: (readonly Leftover[])[];
  finds: number;
}

/** A fresh {@link FakeLeftovers} that finds nothing. */
const fakeLeftovers = (): FakeLeftovers => {
  const leftovers: FakeLeftovers = {
    sequence: [],
    finds: 0,
    find: () => {
      leftovers.finds += 1;
      return Promise.resolve(leftovers.sequence.shift() ?? []);
    },
  };
  return leftovers;
};

/** A full set of fake ports, with the fakes kept for assertions. */
export interface FakeShell {
  readonly ports: ShellPorts;
  readonly app: FakeApp;
  readonly windows: FakeWindows;
  readonly ipc: FakeIpc;
  readonly launcher: FakeLauncher;
  readonly health: FakeHealth;
  readonly logs: FakeLogs;
  readonly record: FakeRecord;
  readonly leftovers: FakeLeftovers;
  readonly shellRecord: FakeShellRecord;
  readonly installer: FakeInstaller;
  readonly tray: FakeTray;
  readonly theme: FakeTheme;
  readonly dialogs: FakeDialogs;
  readonly api: FakeApi;
  readonly files: FakeFiles;
  readonly saved: FakeSavedFiles;
  readonly log: FakeLog;
  /** The clock the user's shell holds the start page by; an instance uses the same one. */
  readonly clock: FakeClock;
}

/** Fresh fake ports. */
export const fakeShell = (): FakeShell => {
  const app = fakeApp();
  const ipc = fakeIpc();
  const created: FakeWindow[] = [];
  const failLoads: string[] = [];
  const windows: FakeWindows = {
    created,
    failLoads,
    create: (options) => {
      const window = fakeWindow(options, failLoads);
      created.push(window);
      return window;
    },
  };
  const launcher = fakeLauncher();
  const health = fakeHealth();
  const logs = fakeLogs();
  const record = fakeRecord();
  const leftovers = fakeLeftovers();
  const shellRecord = fakeShellRecord();
  const installer = fakeInstaller();
  const tray = fakeTray();
  const theme = fakeTheme();
  const dialogs = fakeDialogs();
  const api = fakeApi();
  const files = fakeFiles();
  const saved = fakeSavedFiles();
  const log = fakeLog();
  const clock = fakeClock();
  return {
    ports: {
      app,
      windows,
      ipc,
      launcher,
      health,
      logs,
      record,
      leftovers,
      shellRecord,
      installer,
      tray,
      theme,
      dialogs,
      api,
      files,
      saved,
      log,
      clock,
    },
    app,
    windows,
    ipc,
    launcher,
    health,
    logs,
    record,
    leftovers,
    shellRecord,
    installer,
    tray,
    theme,
    dialogs,
    api,
    files,
    saved,
    log,
    clock,
  };
};
