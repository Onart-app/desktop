import { mkdir, rmdir } from 'node:fs/promises';

import { spawnLogged, watchAdoptedLog } from '../engine/logged-child.ts';

import type { LoggedLauncherOptions } from '../engine/logged-child.ts';
import type { LlmLaunch, LlmLauncher, LlmStarted } from '@onart/core';

/**
 * The real `LlmLauncher`: spawns llama-server hidden and detached from the studio's console, with
 * stdout and stderr appended straight to `launch.logFile` through one file descriptor (so the child keeps writing if
 * the studio dies, and the log's byte count is exact). A log over 10 MiB is first moved to `<name>.1.log`. The
 * resolved `logOffset` is the log's size when this run started, before its start line. `facts` come from the process
 * table right after the spawn; a process that is already gone gets stand-in facts and its `exited()` settles
 * at once. It resolves when the process exists, not when the model is loaded. A launch's `slotDir` is made before the spawn
 * (llama-server refuses a `--slot-save-path` that is not a folder) and removed when that process ends, unless a later start
 * has taken it meanwhile; only an empty folder is removed, so nothing in it is ever lost.

 * @throws {Error} when the exe cannot be spawned, or the process table fails (the child is then ended by its own handle).
 */
export const makeLlamaLauncher = (options: LoggedLauncherOptions): LlmLauncher => {
  let starts = 0;
  /** Removes the slot folder of start `own` when no later start uses it; a folder that is not empty or is held stays. */
  const leave = async (slotDir: string | undefined, own: number): Promise<void> => {
    if (slotDir !== undefined && own === starts) {
      await rmdir(slotDir).catch(() => undefined); // a folder another program holds, or one with a file, stays: nothing is lost
    }
  };
  return {
    keepLog: (logFile, pid) => {
      watchAdoptedLog(options, logFile, pid);
    },
    start: async (launch: LlmLaunch): Promise<LlmStarted> => {
      starts += 1;
      const own = starts;
      if (launch.slotDir !== undefined) {
        await mkdir(launch.slotDir, { recursive: true });
      }
      try {
        const child = await spawnLogged(options, {
          exe: launch.exe,
          args: launch.args,
          logFile: launch.logFile,
          mode: 'detached',
          startLine: launch.exe,
        });
        void child.exited.then(() => leave(launch.slotDir, own));
        return {
          handle: { pid: child.pid, exited: () => child.exited },
          facts: child.facts,
          logOffset: child.logOffset,
        };
      } catch (error) {
        await leave(launch.slotDir, own);
        throw error;
      }
    },
  };
};
