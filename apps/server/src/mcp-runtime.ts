import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { makeCommandRegistration, makeMcpSupervisor } from '@onart/core';
import {
  makeCommandRecordFile,
  makeMcpLauncher,
  makePortProbe,
  makeMcpRecordFile,
  makeWindowsProcessInfo,
  makeWindowsUserPath,
  systemClock,
} from '@onart/infra';

import { withAgentPaths } from './agent-skill.ts';
import { commandLaunchers, writeLauncherExe, writeLaunchers } from './command-launchers.ts';

import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { McpHooksRef } from './settings-agent.ts';
import type {
  CommandRegistration,
  EventBus,
  McpLaunch,
  McpLauncher,
  PortProbe,
  McpSupervisor,
  ProcessInfo,
  UserPath,
} from '@onart/core';
import type { Logger } from 'pino';

/**
 * What a test replaces in the MCP runtime, and the one thing production adds: the launcher. `createApp` has **none** by default,
 * so a test or agent studio can never start `onart mcp --http`; only `main.ts` without `--port` wires the real one
 * ({@link productionMcp}). With no launcher a switched-on studio is `failed` / `no-cli`. Everything else defaults to the real machine.
 */
export interface McpOverrides {
  /** Starts the child. Absent: nothing is ever spawned. */
  launcher?: McpLauncher | undefined;
  /** Asks whether the port answers; a TCP connection by default. */
  probe?: PortProbe | undefined;
  /** The machine's process table (describe, port owner, verified kill); Windows PowerShell by default. */
  info?: ProcessInfo | undefined;
  /**
   * The user's PATH, where the studio registers the `onart` command. `createApp` has **none** by default, so a test or
   * agent studio never touches the real PATH; only {@link productionMcp} wires the real registry.
   */
  userPath?: UserPath | undefined;
  /** The program to run; the layout's `node.exe`. */
  exe?: string | undefined;
  /** The CLI entry it runs; the layout's `cliMain`. */
  cliMain?: string | undefined;
  /** Waits between polls and restarts; real time by default. */
  sleep?: ((ms: number) => Promise<void>) | undefined;
}

/**
 * The agents' side of the production studio: the real launcher (hidden child, stdin held) and the real user PATH for the `onart`
 * command. A process started with `--port` is a test, an agent's or a world's studio and gets neither, so it can never start a
 * server beside the user's or change the PATH.
 */
export const productionMcp = (
  config: Pick<StudioConfig, 'portPinned'>,
): McpOverrides | undefined =>
  config.portPinned
    ? undefined
    : {
        launcher: makeMcpLauncher({ info: makeWindowsProcessInfo() }),
        userPath: makeWindowsUserPath(),
      };

/** The MCP runtime wired over the studio: what `agent.status`, the settings and the shutdown use. */
export interface WiredMcp {
  readonly supervisor: McpSupervisor;
  /** The `onart` command's registration; `none` while it has not run, and forever in a studio that has no user PATH. */
  readonly command: CommandRegistration;
  /** Resolves once the command's registration has ended and its state was published; the studio's stop waits for it, or the publish would meet a closed bus. */
  readonly settled: Promise<void>;
}

/** What {@link startMcpRuntime} is built from. */
export interface McpRuntimeContext {
  /** The config now in force, read at each use. */
  config: () => StudioConfig;
  layout: RuntimeLayout;
  dataDir: string;
  bus: EventBus;
  log: Logger;
  /** The port the studio really listens on now (`--port 0` is told the real one; `network.port` moves it): the child's `ONART_URL` at each start. */
  listeningPort: () => number;
  overrides?: McpOverrides | undefined;
}

/** What to run for `port`, or `undefined` when there is nothing to run (no launcher, or a build that carries no CLI). */
const launchFor = (context: McpRuntimeContext, port: number): McpLaunch | undefined => {
  const { layout, dataDir, listeningPort, overrides = {} } = context;
  const cliMain = overrides.cliMain ?? layout.cliMain;
  if (overrides.launcher === undefined || cliMain === undefined || !existsSync(cliMain)) {
    return undefined;
  }
  const scratch = layout.scratch(dataDir);
  return {
    exe: overrides.exe ?? layout.nodeExe,
    args: [cliMain, 'mcp', '--http', '--port', String(port)],
    env: {
      ONART_URL: `http://127.0.0.1:${String(listeningPort())}`,
      NODE_COMPILE_CACHE: scratch.compileCache,
    },
    logFile: join(dataDir, 'logs', 'mcp.log'),
  };
};

/** The registration of a studio that has none: it never runs and stays `none`. */
const noCommand: CommandRegistration = {
  state: () => 'none',
  register: () => Promise.resolve('none'),
};

/**
 * The `onart` command's registration for this studio, or {@link noCommand} when it has no user PATH (a test's or agent's studio),
 * no folder of its own for the command (a worktree's) or the build carries no CLI to launch.
 */
const commandOf = (
  context: McpRuntimeContext,
  error: (error: unknown) => void,
): CommandRegistration => {
  const { layout, dataDir, overrides = {} } = context;
  const cliMain = overrides.cliMain ?? layout.cliMain;
  const folder = layout.commandDir;
  if (overrides.userPath === undefined || cliMain === undefined || folder === undefined) {
    return noCommand;
  }
  const target = {
    nodeExe: overrides.exe ?? layout.nodeExe,
    cliMain,
    compileCache: layout.scratch(dataDir).compileCache,
  };
  const launchers = commandLaunchers(target);
  const { launcherExe } = layout;
  return makeCommandRegistration({
    path: overrides.userPath,
    folder,
    registered: makeCommandRecordFile(join(dataDir, 'run', 'command.json')),
    writeLaunchers: async () => {
      await writeLaunchers(folder, launchers);
      if (launcherExe !== undefined) {
        await writeLauncherExe(folder, launcherExe, target);
      }
    },
    onError: error,
  });
};

const noLauncher: McpLauncher = {
  start: () =>
    Promise.reject(new Error('This studio does not start the MCP server (no launcher is wired)')),
};

/**
 * The studio's MCP server runtime: core's supervisor over infra's launcher, probe and record file
 * (`data/run/mcp.json`). The setting `agent.mcp.enabled` starts and ends `onart mcp --http` live; `agent.mcp.port` moves it. The
 * state goes out as `agent.mcp` events, once per change. Binds the settings' hook and boots the supervisor (a leftover child is
 * ended by its record; the server starts when the switch is on).
 */
export const startMcpRuntime = async (
  context: McpRuntimeContext,
  hooks: McpHooksRef,
): Promise<WiredMcp> => {
  const { config, dataDir, bus, log, overrides = {} } = context;
  const mcpLog = log.child({ module: 'agent' });
  // The supervisor reports its first states while it boots; the SPA asks `agent.status`, so those are no news.
  let live = false;
  let last = '';
  const command = commandOf(context, (error) => {
    mcpLog.error({ err: error }, 'cannot register the onart command on the PATH');
  });
  const supervisor: McpSupervisor = makeMcpSupervisor({
    launcher: overrides.launcher ?? noLauncher,
    probe: overrides.probe ?? makePortProbe(),
    records: makeMcpRecordFile(join(dataDir, 'run', 'mcp.json')),
    info: overrides.info ?? makeWindowsProcessInfo(),
    clock: systemClock,
    sleep: overrides.sleep ?? ((ms) => delay(ms)),
    config: () => config().agent.mcp,
    launch: (port) => launchFor(context, port),
    onChange: () => {
      const status = supervisor.status();
      const key = JSON.stringify(status);
      if (live && key !== last) {
        bus.publish({
          type: 'agent.mcp',
          data: withAgentPaths(status, context.layout, command.state()),
        });
      }
      last = key;
    },
    onError: (error) => {
      mcpLog.error({ err: error }, 'the MCP runtime hit an unexpected error');
    },
  });
  // A start waits for the port to answer (up to 15 s) and a settings call must not: both run in the background.
  const inBackground = (run: () => Promise<void>): void => {
    void run()
      .then(() => {
        const { state, port, reason } = supervisor.status();
        mcpLog.info({ state, port, reason }, 'mcp server');
      })
      .catch((error: unknown) => {
        mcpLog.error({ err: error }, 'cannot apply the MCP settings');
      });
  };
  const applyInBackground = (): void => {
    inBackground(() => supervisor.apply());
  };
  hooks.current = {
    changed: applyInBackground,
    studioMoved: () => {
      inBackground(() => supervisor.restart());
    },
  };
  await supervisor.reap().catch((error: unknown) => {
    mcpLog.error({ err: error }, 'cannot check for a stale MCP server');
  });
  last = JSON.stringify(supervisor.status());
  live = true;
  // The studio is open as soon as the child is spawned: it does not wait for the port.
  applyInBackground();
  // Never awaited: PowerShell may take seconds and the studio is open without it. The open section hears the outcome.
  const settled = command.register().then((state) => {
    if (state !== 'none') {
      bus.publish({
        type: 'agent.mcp',
        data: withAgentPaths(supervisor.status(), context.layout, state),
      });
    }
  });
  return { supervisor, command, settled };
};
