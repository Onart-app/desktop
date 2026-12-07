import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';

import { rotateIfLarge } from '@onart/infra';

import { CONSOLE_LOG_ENV } from './console-log.ts';

import type { RuntimeLayout } from '../runtime-layout.ts';
import type { ServerSpawner, SpawnedServer } from './ports.ts';

/** Where to start the server: its data dir and, when it differs from config, its port. */
export interface SpawnOptions {
  readonly dataDir: string;
  /** Passed as `--data-dir` only when the caller named one; a packaged build always passes it. */
  readonly dataDirFlag: boolean;
  /** Passed as `--port` when set (tests; the shortcut uses config.json). */
  readonly port: number | undefined;
  /** Where the server's entry, `node.exe` and scratch folders are; the process's own layout by default. */
  readonly layout: RuntimeLayout;
}

/** The process to start: what `spawn` is called with, apart from the log handles. */
export interface ServerLaunch {
  readonly command: string;
  readonly args: string[];
  readonly cwd: string;
  /** Only the variables the launcher sets; the caller merges them over its own environment. */
  readonly env: { NODE_COMPILE_CACHE: string; TEMP: string; TMP: string };
  /** Folders to create before the start. */
  readonly folders: string[];
}

/**
 * What to run for the server in `layout`: the layout's `node.exe` on its entry file (dev: the
 * pinned Node 26 of `process.execPath` on `apps/server/src/main.ts`; packaged: the
 * bundled `node.exe` on `main.mjs`), its working directory, and `NODE_COMPILE_CACHE`, `TEMP`
 * and `TMP` under `<repo>\.cache` or, packaged, under the data dir. Pure: starts nothing.
 */
export const serverLaunch = (options: SpawnOptions): ServerLaunch => {
  const { layout, dataDir } = options;
  const scratch = layout.scratch(dataDir);
  const args = [layout.serverMain];
  if (options.dataDirFlag) args.push('--data-dir', dataDir);
  if (options.port !== undefined) args.push('--port', String(options.port));
  return {
    command: layout.nodeExe,
    args,
    cwd: layout.serverCwd(dataDir),
    env: { NODE_COMPILE_CACHE: scratch.compileCache, TEMP: scratch.tmp, TMP: scratch.tmp },
    folders: [scratch.tmp],
  };
};

/**
 * Starts the server as `serverLaunch` says: hidden, detached, its own process group, stdout
 * and stderr appended to `<data-dir>/logs/server-console.log` (moved to `server-console.1.log` first when over 10 MiB; the server
 * rotates it the same way while it runs, `keepConsoleLog`, told the file by `ONART_CONSOLE_LOG`).
 * The launcher does not wait for it to end.
 */
export const nodeServerSpawner = (options: SpawnOptions): ServerSpawner => {
  const logDir = join(options.dataDir, 'logs');
  const consoleLog = join(logDir, 'server-console.log');
  const spawnServer = async (): Promise<SpawnedServer> => {
    mkdirSync(logDir, { recursive: true });
    const launch = serverLaunch(options);
    for (const folder of launch.folders) mkdirSync(folder, { recursive: true });
    await rotateIfLarge(consoleLog); // 10 MiB, one older generation; a log it cannot move is appended to
    const out = openSync(consoleLog, 'a');
    try {
      const child = spawn(launch.command, launch.args, {
        cwd: launch.cwd,
        detached: true,
        windowsHide: true,
        stdio: ['ignore', out, out],
        env: { ...process.env, ...launch.env, [CONSOLE_LOG_ENV]: consoleLog },
      });
      const exited = new Promise<number | null>((resolve) => {
        child.once('exit', (code) => {
          resolve(code);
        });
        child.once('error', () => {
          resolve(null);
        });
      });
      child.unref();
      if (child.pid === undefined) {
        return { pid: -1, exited };
      }
      return { pid: child.pid, exited };
    } finally {
      closeSync(out);
    }
  };
  return { spawn: spawnServer, consoleLog };
};
