/*
 * The shell's entry. It runs on Electron's own Node (24), so it carries no
 * `node-guard.ts` (that one exits below Node 26); the studio's server never runs on it;
 * it drives the launcher on the bundled `node.exe`. It is meant to run from the
 * bundle `scripts/build-app` writes, where the preload sits beside it as `preload.cjs`: `electron <out>/shell/main.mjs --data-dir <dir> [--port <n>]`; an installed app (`app.isPackaged`) needs no `--data-dir`: it reads `<install>\\onart-data.json`, else uses an earlier build's `<install>\\data` or `<home>\\Onart\\data`.
 */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { app, dialog } from 'electron';

import { PRODUCT_NAME } from '@onart/contracts/light';

import { agentFlagsProblem } from './agent-gate.ts';
import { APP_EXE_ENV, applyAppIdentity, exeIdentity, setDevCopy } from './app-identity.ts';
import { agentConfigOf } from './agent-start.ts';
import { takeAgentSecrets } from './agent/secrets.ts';
import { parseShellArgs } from './args.ts';
import { systemClock } from './clock.ts';
import { configuredPort } from './configured-port.ts';
import { handleDataFolderProblem } from './data-folder-box.ts';
import { nodeDataFolderFiles, nodeDataFolderLook } from './data-folder-files.ts';
import { nodeSavedFiles } from './saved-files.ts';
import { pointerFile, resolveDataFolder } from './data-folder.ts';
import { electronLoginItemOs, electronPorts, electronScreen } from './electron-ports.ts';
import { fetchHealthPort } from './health-probe.ts';
import { hmrFlagProblem } from './hmr.ts';
import { nodeInstallerRunner } from './installer-runner.ts';
import { nodeLauncherRunner } from './launcher-runner.ts';
import { fileLeftovers } from './leftovers.ts';
import { fileLogTail } from './log-tail.ts';
import { fileRunRecord } from './run-record.ts';
import { fileShellRecord } from './shell-record.ts';
import { createLoginItem } from './login-item.ts';
import { optional } from './optional.ts';
import { bundleResources, readBuildId, readTextIfThere, shellResources } from './resources.ts';
import { errorText, createShellLog, shellLogFile } from './shell-log.ts';
import { openShellLogFile } from './shell-log-file.ts';
import { startShell } from './shell.ts';
import { showStartFailure } from './start-failure.ts';
import { orpcStudioApi } from './studio-api.ts';
import { createStudioEndpoint } from './studio-endpoint.ts';

import type { ShellArgs } from './args.ts';
import type { DataFolderSource } from './data-folder.ts';
import type { AgentHostPort, LoginItemPort } from './ports.ts';
import type { ShellLog } from './shell-log.ts';

/** The shell's log once the data folder is known; before that an uncaught error has only stderr. */
let shellLog: ShellLog | undefined;

// An error nobody caught goes to the shell's log (stderr before there is one), never to Electron's own box.
process.on('uncaughtException', (error) => {
  if (shellLog === undefined) process.stderr.write(`${PRODUCT_NAME} shell: ${errorText(error)}\n`);
  else shellLog.error('uncaught-exception', { reason: errorText(error) });
});
process.on('unhandledRejection', (reason) => {
  if (shellLog === undefined) process.stderr.write(`${PRODUCT_NAME} shell: ${errorText(reason)}\n`);
  else shellLog.error('unhandled-rejection', { reason: errorText(reason) });
});

/**
 * Ends the process with a message. A dev run from a console has stderr for it; an installed app and a dev run started by
 * `Onart.exe` have none, so they open a window on a page that says why (`start-failure.ts`) and end when the window closes.
 */
const fail = (message: string, code: number): void => {
  process.stderr.write(`${PRODUCT_NAME} shell: ${message}
`);
  if (!app.isPackaged && process.env[APP_EXE_ENV] === undefined) {
    app.exit(code);
    return;
  }
  try {
    void showStartFailure(
      {
        app: electron.app,
        windows: electron.windows,
        bootDir: resources.bootDir,
        showErrorBox: (title, content) => {
          dialog.showErrorBox(title, content);
        },
      },
      message,
      code,
    );
  } catch {
    // a failure before the resources and the ports exist (a broken dev marker) has no window to show: it ends as a console run does
    app.exit(code);
  }
};

/** Ends the process with what went wrong, exit code 1. */
const failWith = (error: unknown): void => {
  fail(error instanceof Error ? error.message : String(error), 1);
};

/** The pointer file `setDataFolder` may write for a folder found by `source`; none for `--data-dir` and for a dev run. */
const pointerFor = (source: DataFolderSource, install: string | undefined): string | undefined =>
  source !== 'args' && install !== undefined ? pointerFile(install) : undefined;

// The server, the launcher, `node.exe` and the marker lie beside the shell's folder, or, in the
// dev bundle only (`ONART_AGENT`), in the repo the dev marker names; never when packaged.
const { resources, dev } = (() => {
  // The release bundle replaces ONART_AGENT by `false`: the dev branch and its marker name are dropped.
  if (!ONART_AGENT) return { resources: bundleResources(import.meta.dirname), dev: false };
  try {
    return shellResources(import.meta.dirname, {
      packaged: app.isPackaged,
      readText: readTextIfThere,
    });
  } catch (error) {
    // A broken dev marker stops the shell with its message; it never falls back to another layout.
    fail(error instanceof Error ? error.message : String(error), 1);
    throw error;
  }
})();
// The broker's tokens leave the environment before `ready`: Electron's other processes inherit it (amendment 11).
const secrets = ONART_AGENT ? takeAgentSecrets(process.env) : undefined;
// The user's window started by `Onart.exe` is the app's taskbar button (its pin starts the app again); only the dev shell has an exe.
const exeTaskbar =
  ONART_AGENT && !app.isPackaged
    ? exeIdentity(process.env[APP_EXE_ENV], process.argv.slice(1))
    : undefined;
// The copy run from the repository is the dev copy: its name shows in the window title and the tray's tooltip (its icons come with its resources).
setDevCopy(ONART_AGENT && dev && !app.isPackaged);
const electron = electronPorts(resources.appIcon, resources.trayIcons, resources.dragIcon, {
  ...optional('taskbar', exeTaskbar),
  onSyncError: (error) => {
    // the shell's log exists once the data folder is known; a failure before that has nowhere to go but stderr
    if (shellLog === undefined)
      process.stderr.write(`${PRODUCT_NAME} shell: ${errorText(error)}\n`);
    else shellLog.warn('sync-call-failed', { reason: errorText(error) });
  },
});
applyAppIdentity(electron.app, app.isPackaged, exeTaskbar);
const files = nodeDataFolderFiles();

/**
 * Autostart exists in a packaged build only; off until the user switches it on. No --data-dir
 * in the entry (the pointer decides, 6.3c); only a `--port` the shell was given is passed on: a
 * config port is read again at login. An app instance has none either way.
 */
const loginItemFor = (args: ShellArgs): LoginItemPort | undefined => {
  if (args.instance !== undefined) return undefined;
  return createLoginItem(electronLoginItemOs(), { ...optional('port', args.port) });
};

/**
 * The agent API's host: only on the dev shell (the bundle constant, the dev layout, not
 * packaged: the locks of `agent-gate.ts`). The binding `electron-agent.ts` is loaded by a dynamic `import()`
 * inside `start`, which `startAgent` calls after `ready`, never in the first tick; in the release bundle
 * `ONART_AGENT` is `false`, so the import and the module are not in it.
 */
const agentHost = (): AgentHostPort | undefined => {
  if (!ONART_AGENT || !dev || app.isPackaged) return undefined;
  return {
    start: async (input) => {
      const { electronAgentHost } = await import('./electron-agent.ts');
      return electronAgentHost().start(input);
    },
  };
};

/**
 * Whether the window loads the SPA from the Vite dev server: the flag, on the dev bundle's layout,
 * not packaged. The second of the two locks; `start` already refused the flag anywhere else (`hmrFlagProblem`).
 */
const hmrOn = (args: ShellArgs): boolean =>
  ONART_AGENT && dev && !app.isPackaged && args.hmr === true;

/** The text of `<dataDir>\\config.json`; undefined when it cannot be read (the default port then). */
const configTextOf = (dataDir: string): string | undefined => {
  try {
    return readTextIfThere(join(dataDir, 'config.json'));
  } catch {
    return undefined;
  }
};

/**
 * Starts the shell on `dataDir`; `pointer` is the file a change of folder would write. Synchronous up
 * to `startShell`, whose first steps (Electron's folders, an instance's switches, the lock) run in
 * this same tick (see `start`).
 */
const runShell = (
  args: ShellArgs,
  dataDir: string,
  pointer: string | undefined,
): Promise<unknown> => {
  // The port: `--port`, else the studio's own `ports.server` (the settings page writes it).
  const port = args.port ?? configuredPort(configTextOf(dataDir));
  const buildId = readBuildId(resources.markerFile);
  const endpoint = createStudioEndpoint(port);
  const log = createShellLog(openShellLogFile(shellLogFile(dataDir)));
  shellLog = log;
  // The folder in force: a switch of the data folder moves it (through `config.dataDir`), and the records, the leftovers and the
  // configured port follow. The shell's own state (its log, Electron's folders, the look) stays in the start folder.
  const folder = { dataDir };
  const forceFolder = (): string => folder.dataDir;
  return startShell(
    {
      ...electron,
      files,
      saved: nodeSavedFiles(),
      agent: agentHost(),
      clock: systemClock,
      screen: electronScreen(),
      launcher: nodeLauncherRunner({
        nodeExe: resources.nodeExe,
        launcherMain: resources.launcherMain,
        cwd: dataDir,
      }),
      health: fetchHealthPort(() => endpoint.origin()),
      logs: fileLogTail(),
      record: fileRunRecord(forceFolder),
      leftovers: args.instance === undefined ? fileLeftovers(forceFolder) : undefined,
      // only the user's shell is on record: an app instance may share its data folder and must never clear the user's record at its quit
      shellRecord:
        args.instance === undefined
          ? // a dev shell names its bundle (`<bundle>/shell/main.mjs`), so a later start never prunes the folder it runs from
            fileShellRecord(forceFolder, {
              files,
              bundleDir: dev && !app.isPackaged ? dirname(import.meta.dirname) : undefined,
            })
          : undefined,
      api: orpcStudioApi(() => endpoint.origin()),
      // only the installed app of the user runs an installer: a dev shell and an app instance never replace the files they run from
      installer: args.instance === undefined && app.isPackaged ? nodeInstallerRunner() : undefined,
      loginItem: loginItemFor(args),
      log,
    },
    {
      get dataDir(): string {
        return folder.dataDir;
      },
      set dataDir(next: string) {
        folder.dataDir = next;
      },
      port,
      explicitPort: args.port !== undefined,
      preloadPath: join(import.meta.dirname, 'preload.cjs'),
      buildId,
      acceptDevBuild: dev,
      endpoint,
      ...optional('instance', args.instance),
      ...agentConfigOf(args.agentPort, secrets),
      ...optional('pointer', pointer),
      ...optional('hmr', hmrOn(args) ? true : undefined),
      // Electron's creation time of this process, so the phase log counts from the launch itself
      ...optional('launchedAt', process.getCreationTime() ?? undefined),
      readConfigPort: () =>
        readFile(join(folder.dataDir, 'config.json'), 'utf8').then(configuredPort, () =>
          configuredPort(undefined),
        ),
    },
  ).catch((error: unknown) => {
    // A start that throws ends the shell (`failWith`); the log keeps why.
    log.error('start-failed', { reason: errorText(error) });
    throw error;
  });
};

/** Finds the data folder, then starts the shell on it, or shows why that cannot be done (synchronous to the first `await`). */
const run = (args: ShellArgs): Promise<unknown> => {
  // An installed app finds its data folder in the pointer file or the default; a dev run needs --data-dir.
  const install = app.isPackaged ? resources.installDir : undefined;
  const look = nodeDataFolderLook();
  const found = resolveDataFolder({ explicit: args.dataDir, install, look });
  if (found.kind === 'unset') {
    fail(found.message, 2);
    return Promise.resolve(undefined);
  }
  if (found.kind === 'problem') {
    // Never an empty studio in place of lost projects: a box, then a fresh process (data-folder-box.ts).
    return handleDataFolderProblem(
      { app: electron.app, windows: electron.windows, files },
      { install: resources.installDir, home: look.home, bootDir: resources.bootDir },
      found.problem,
    );
  }
  return runShell(args, found.dataDir, pointerFor(found.source, install));
};

/** Why the dev-only flags (the agent's, `--hmr`) may not be used by this shell, or undefined. */
const flagsProblem = (args: ShellArgs): string | undefined => {
  const kind = { dev, packaged: app.isPackaged };
  return agentFlagsProblem(args, kind) ?? hmrFlagProblem(args, kind);
};

/** Parses the command line, refuses what this shell may not do, and runs. */
const start = (): void => {
  const args = parseShellArgs(process.argv.slice(1), dev ? resources.installDir : undefined, {
    packaged: app.isPackaged,
  });
  if ('error' in args) {
    fail(args.error, 2);
    return;
  }
  const refused = flagsProblem(args);
  if (refused !== undefined) {
    fail(refused, 2);
    return;
  }
  // No `await` before Electron's folders and switches are set: once the main script yields, Chromium
  // fixes its profile folder and reads its switches, and a folder set later is ignored (`Local State`
  // and the GPU caches went to `%APPDATA%\\Electron`). `run` is synchronous up to the first
  // `await` inside `startShell` (or the data-folder box), which comes after them.
  try {
    run(args).catch(failWith);
  } catch (error) {
    failWith(error);
  }
};

start();
