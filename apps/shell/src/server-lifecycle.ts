/**
 * The shell's half of the server lifecycle: attach to a
 * studio that already answers `/health`, else run the launcher's `up` on the bundled Node 26 and
 * wait for it, and tell any failure apart. Everything goes through ports, so the tests run every
 * branch on fakes. The server stays a detached process; the shell never spawns it itself.
 */
import { join, resolve } from 'node:path';

import { PRODUCT_NAME, dataKeyOfPath } from '@onart/contracts/light';

import { DEV_BUILD } from './resources.ts';
import { errorText } from './shell-log.ts';
import { words } from './speech.ts';
import { LAUNCH_TIMEOUT_MS, classifyLaunch, launchedPort } from './start-problem.ts';
import { livePort } from './studio-endpoint.ts';

import type { Health } from '@onart/contracts';
import type {
  AppPort,
  ClockPort,
  HealthPort,
  LauncherRun,
  LauncherRunnerPort,
  LogTailPort,
} from './ports.ts';
import type { ShellLog } from './shell-log.ts';
import type { StartProblem } from './start-problem.ts';
import type { StudioEndpoint } from './studio-endpoint.ts';

/** The ports the lifecycle uses. */
export interface LifecyclePorts {
  readonly launcher: LauncherRunnerPort;
  readonly health: HealthPort;
  readonly logs: LogTailPort;
  /** The clock the start polls `/health` by: with it, the start goes on at its own studio's first answer (see {@link runUp}). */
  readonly clock?: ClockPort | undefined;
}

/** What the lifecycle is told. */
export interface LifecycleConfig {
  /**
   * Absolute data dir; the launcher is started with it and the server's log lives below it. It is the folder in force: a switch of
   * the data folder (`data-folder-switch.ts`) moves it, and every start, stop and log of the shell reads it after that.
   */
  dataDir: string;
  /** The studio's port: the shell's `--port`, else `ports.server` of the config. */
  readonly port: number;
  /**
   * True when `port` came from the shell's `--port`: the launcher gets it too, and a studio started
   * with `--port` listens on this PC only. Otherwise the launcher reads the same config.
   */
  readonly explicitPort?: boolean;
  /** The build id of this shell's bundle; a server of another build is a mismatch. */
  readonly buildId: string;
  /**
   * True only for a shell on the repo's dev layout (`shellResources` chose it):
   * a studio that reports the repo's own `dev` build is accepted as well. A packaged shell never
   * has it, so it still refuses a `dev` studio.
   */
  readonly acceptDevBuild?: boolean;
  /**
   * Reads `ports.server` from the config again: the user can change `network.port`
   * while the shell runs. Ignored with an explicit `--port`. Absent: `port` stays.
   */
  readonly readConfigPort?: () => Promise<number>;
  /** Told the port the studio is found on, for the health probe and the API client. */
  readonly endpoint?: StudioEndpoint;
}

/** The outcome: the studio is up (and whether it already was), or why it is not. */
export type StudioStart =
  | { readonly kind: 'ready'; readonly attached: boolean; readonly port: number }
  | { readonly kind: 'problem'; readonly problem: StartProblem };

/** The server's console log, where its stdout and stderr go (`spawn-server.ts` writes it). */
export const serverConsoleLog = (dataDir: string): string =>
  join(dataDir, 'logs', 'server-console.log');

/**
 * The launcher's `down` arguments for a stop by the user's own hand (the tray, the window, his logoff): `--force`, so it stops
 * the studio even while an anonymous session lives and purges it, as his quit should. A stop on anyone else's behalf
 * (an agent's quit of his window, a data-folder switch) takes plain {@link launcherArgs} and is refused then.
 */
export const leadDownArgs = (config: LifecycleConfig): string[] => [
  ...launcherArgs(config),
  '--force',
];

/**
 * The launcher's arguments: the shell's data dir, so config.json cannot send it elsewhere, and
 * the port only when the shell was given one (`--port`); without it the launcher reads
 * `ports.server` from the same config the shell read, and the studio follows `network.lan`.
 */
export const launcherArgs = (config: LifecycleConfig): string[] => [
  '--data-dir',
  config.dataDir,
  ...(config.explicitPort === true ? ['--port', String(config.port)] : []),
];

/** Opens the server's console log in the system's viewer (a page's «Відкрити журнал»); a refusal is logged, never thrown. */
export const openServerLog = (
  ports: { readonly app: AppPort; readonly log: ShellLog },
  config: Pick<LifecycleConfig, 'dataDir'>,
): void => {
  ports.app.openPath(serverConsoleLog(config.dataDir)).catch((error: unknown) => {
    ports.log.warn('log-open-failed', { reason: errorText(error) });
  });
};

/** Whether the launcher's `down` ended the server: it exited 0 and did not time out. */
export const downEnded = (run: LauncherRun): boolean => !run.timedOut && run.exitCode === 0;

/** Whether `build` is the one this shell expects: its own, or (on the dev layout only) the repo's `dev`. */
const buildAccepted = (config: LifecycleConfig, build: string | undefined): boolean =>
  build === config.buildId || (config.acceptDevBuild === true && build === DEV_BUILD);

/** What a server that answers `/health` means for this shell: ready, or another build. */
export const judgeBuild = (
  config: LifecycleConfig,
  health: Health,
  port: number,
  attached: boolean,
): StudioStart =>
  buildAccepted(config, health.build)
    ? { kind: 'ready', attached, port }
    : {
        kind: 'problem',
        problem: {
          kind: 'build-mismatch',
          server: health.build ?? words().noticePage.legacyBuild,
          shell: config.buildId,
        },
      };

/**
 * Whether the studio that answers is the other copy of Onart (it serves another data folder). The launcher is the judge of that: its
 * `up` joins a studio of its own data folder and refuses any other as `other-copy`, so the shell asks it whenever a studio reports a
 * data-folder key; an older studio that reports none is judged by its build alone.
 */
const otherCopyOn = async (
  ports: LifecyclePorts,
  config: LifecycleConfig,
  running: Health,
  port: number,
): Promise<StudioStart | undefined> => {
  if (running.dataKey === undefined) return undefined;
  const run = await ports.launcher.run('up', launcherArgs({ ...config, port }), LAUNCH_TIMEOUT_MS);
  const verdict = await classifyLaunch(run, port, () => Promise.resolve(''));
  return verdict.kind === 'problem' && verdict.problem.kind === 'other-copy'
    ? { kind: 'problem', problem: verdict.problem }
    : undefined;
};

/** How often `/health` is asked while the launcher brings the studio up. */
const EARLY_POLL_MS = 50;

/**
 * The first `/health` answer of this folder's own studio: an Onart that reports the folder's data key. Another program, another
 * copy (another key) and a studio that reports no key never count. Resolves undefined when `launch` ends first.
 */
const firstOwnAnswer = (
  ports: { readonly health: HealthPort; readonly clock: ClockPort },
  dataKey: string,
  launch: Promise<unknown>,
): Promise<Health | undefined> =>
  new Promise((resolve) => {
    let asking = false;
    const stop = ports.clock.every(EARLY_POLL_MS, () => {
      if (asking) return;
      asking = true;
      void ports.health
        .check()
        .then((health) => {
          if (health?.dataKey !== dataKey) return;
          stop();
          resolve(health);
        })
        .finally(() => {
          asking = false;
        });
    });
    const over = (): void => {
      stop();
      resolve(undefined);
    };
    launch.then(over, over);
  });

/**
 * `up` through the launcher, which the shell does not wait out: the shell goes on at the first `/health` of its own folder's studio,
 * long before the launcher's own exit (its process look and its poll take seconds on a busy PC). Without a clock to poll by, or
 * when nothing of the folder's own answers first, it waits for the launcher's verdict as it always did.
 */
const runUp = async (
  ports: LifecyclePorts,
  config: LifecycleConfig,
  args: string[],
): Promise<{ readonly run: LauncherRun } | { readonly answered: Health }> => {
  const launch = ports.launcher.run('up', args, LAUNCH_TIMEOUT_MS);
  const { health, clock } = ports;
  if (clock === undefined) return { run: await launch };
  // a launcher that fails to run rejects the race, as it rejected the wait before
  const answered = await Promise.race([
    launch.then(() => undefined),
    firstOwnAnswer({ health, clock }, dataKeyOfPath(resolve(config.dataDir)), launch),
  ]);
  return answered === undefined ? { run: await launch } : { answered };
};

/** `up` through the launcher, then the server's `/health`; `port` is where the config says it lives. */
const launchStudio = async (
  ports: LifecyclePorts,
  config: LifecycleConfig,
  port: number,
): Promise<StudioStart> => {
  const tail = (): Promise<string> => ports.logs.tail(serverConsoleLog(config.dataDir));
  const up = await runUp(ports, config, launcherArgs({ ...config, port }));
  if ('answered' in up) {
    config.endpoint?.set(port);
    return judgeBuild(config, up.answered, port, false);
  }
  const { run } = up;
  const verdict = await classifyLaunch(run, port, tail);
  if (verdict.kind === 'problem') return { kind: 'problem', problem: verdict.problem };
  // A server started before a port change still runs on the old port: the launcher says which.
  const found = launchedPort(run) ?? port;
  config.endpoint?.set(found);

  const started = await ports.health.check();
  if (started === undefined) {
    return {
      kind: 'problem',
      problem: {
        kind: 'failed',
        message: `The launcher says ${PRODUCT_NAME} runs, but http://127.0.0.1:${String(found)}/health does not answer`,
        logTail: await tail(),
      },
    };
  }
  return judgeBuild(config, started, found, false);
};

/**
 * Brings the studio up. `onStarting` runs once, just before the launcher is started (the shell
 * shows its «starting» window then); an attach to a running server never calls it. A running
 * server of another build is a `build-mismatch`, whether it was found or just started. The port
 * is read from the config again first (the user may have changed it).
 */
export const ensureStudio = async (
  ports: LifecyclePorts,
  config: LifecycleConfig,
  onStarting: () => void,
): Promise<StudioStart> => {
  // The config's port now (it can have changed), unless `--port` pins it.
  const reread = config.explicitPort === true ? undefined : config.readConfigPort;
  const before = livePort(config);
  const port = reread === undefined ? before : await reread();
  // The probe looks where the studio should be; the guards trust the endpoint too, so a start that finds no studio of ours
  // (another program on the port, another build, no answer) puts it back where the studio last was.
  config.endpoint?.set(port);
  const look = async (): Promise<StudioStart> => {
    const running = await ports.health.check();
    if (running !== undefined) {
      const other = await otherCopyOn(ports, config, running, port);
      return other ?? judgeBuild(config, running, port, true);
    }
    onStarting();
    return launchStudio(ports, config, port);
  };
  // A start that throws (the launcher cannot be run) restores the endpoint as a refused one does.
  const start = await look().catch((error: unknown) => {
    config.endpoint?.set(before);
    throw error;
  });
  if (start.kind !== 'ready') config.endpoint?.set(before);
  return start;
};
