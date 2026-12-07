import { spawnLogged } from '../engine/logged-child.ts';

import type { LoggedLauncherOptions } from '../engine/logged-child.ts';
import type { McpLaunch, McpLauncher, McpStarted } from '@onart/core';

/**
 * The real `McpLauncher`: spawns `onart mcp --http` hidden, with its stdin a pipe the studio holds open and
 * only ever closes — the child's watchdog ends it when the pipe closes, so a studio that dies hard takes it along — and its
 * stdout and stderr appended straight to `launch.logFile` through one file descriptor. A log over 10 MiB is first moved to
 * `<name>.1.log`. `launch.env` is set on top of the studio's own environment. `facts` come from the process table right after
 * the spawn; a process already gone gets stand-in facts. It resolves when the process exists, not when its port answers.

 * @throws {Error} when the program cannot be spawned, or the process table fails (the child is then ended by its own handle).
 */
export const makeMcpLauncher = (options: LoggedLauncherOptions): McpLauncher => ({
  start: async (launch: McpLaunch): Promise<McpStarted> => {
    const child = await spawnLogged(options, {
      exe: launch.exe,
      args: launch.args,
      logFile: launch.logFile,
      mode: 'leashed',
      env: launch.env,
      startLine: [launch.exe, ...launch.args].join(' '),
    });
    return {
      handle: {
        pid: child.pid,
        exited: () => child.exited,
        closeStdin: () => {
          child.stdin?.end();
        },
      },
      facts: child.facts,
    };
  },
});
