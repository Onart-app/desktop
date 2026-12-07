import { setTimeout as sleep } from 'node:timers/promises';
import { join } from 'node:path';

import { makeEngineSupervisor } from '@onart/core';

import { systemClock } from '../clock/system-clock.ts';
import { makeEngineLauncher } from './engine-launcher.ts';
import { makeEngineRecordFile } from './engine-record-file.ts';
import { makeSystemStatsProbe } from './system-stats-probe.ts';
import { makeWindowsProcessInfo } from './windows-processes.ts';

import type { EngineInstall } from './engine-install.ts';
import type { EngineOutputWriter } from './engine-launcher.ts';
import type { Clock, EngineSupervisor, EngineSupervisorDeps } from '@onart/core';
import type { EngineStatus } from '@onart/contracts';

/** What `makeComfySupervisor` needs; the rest has defaults. */
interface ComfySupervisorOptions {
  readonly install: EngineInstall;
  /** The studio data dir: `engine/` (ComfyUI's folders), `logs/engine.log`, `run/engine.json`. */
  readonly dataDir: string;
  /** Config `ports.engine` (9241 by default); the next free one up to +8 is taken. */
  readonly firstPort: number;
  readonly onState: (status: EngineStatus) => void;
  /** ComfyUI flags after `--`, e.g. `['--cpu']` (tests and recordings: no GPU); a function is asked at every spawn. */
  readonly extraArgs?: readonly string[] | (() => readonly string[]);
  /** The user's extra flags the last spawn was given: a failed start names them; see `EngineSupervisorDeps.startFlags`. */
  readonly startFlags?: () => readonly string[];
  /** True for an installed app: the engine's folders may lie on the system drive; see `EngineLauncherOptions.allowSystemDrive`. */
  readonly allowSystemDrive?: boolean;
  /** Where the engine's output goes instead of `logs/engine.log` while it gives a writer; see `EngineLauncherOptions.route`. */
  readonly outputRoute?: () => EngineOutputWriter | undefined;
  /** Runs before every engine start (the server writes `extra_model_paths.yaml` here). */
  readonly beforeStart?: () => Promise<void>;
  readonly clock?: Clock;
  readonly timings?: EngineSupervisorDeps['timings'];
}

/**
 * The ComfyUI engine supervisor, wired: core's `makeEngineSupervisor` over the venv
 * launcher, PowerShell process facts, the `/system_stats` probe and `run/engine.json`.
 * The composition root calls this once and passes `onState` to the EventBus.
 */
export const makeComfySupervisor = (options: ComfySupervisorOptions): EngineSupervisor => {
  const info = makeWindowsProcessInfo();
  const identity = { home: options.install.home, dataDir: options.dataDir };
  return makeEngineSupervisor({
    kind: 'comfy',
    process: makeEngineLauncher({
      install: options.install,
      dataDir: options.dataDir,
      logFile: join(options.dataDir, 'logs', 'engine.log'),
      info,
      identity,
      ...(options.beforeStart === undefined ? {} : { prepare: options.beforeStart }),
      ...(options.outputRoute === undefined ? {} : { route: options.outputRoute }),
      ...(options.extraArgs === undefined ? {} : { extraArgs: options.extraArgs }),
      ...(options.allowSystemDrive === undefined
        ? {}
        : { allowSystemDrive: options.allowSystemDrive }),
    }),
    info,
    probe: makeSystemStatsProbe(),
    records: makeEngineRecordFile(join(options.dataDir, 'run', 'engine.json')),
    clock: options.clock ?? systemClock,
    sleep: (ms) => sleep(ms),
    identity,
    firstPort: options.firstPort,
    onState: options.onState,
    ...(options.startFlags === undefined ? {} : { startFlags: options.startFlags }),
    ...(options.timings === undefined ? {} : { timings: options.timings }),
  });
};
