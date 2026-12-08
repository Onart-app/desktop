import { INSTALL_STEP_IDS } from '@onart/contracts';

import type { InstallBytes, InstallStepId, TorchBuild } from '@onart/contracts';
import type { ActFiles } from '@onart/core';
import type { CaptureNodeList } from './node-list.ts';

/**
 * The steps of an install, in order; `preflight` is the guards and checks before any change. The ids are the
 * contract's: the SPA labels them from there.
 */
export const INSTALL_STEPS = INSTALL_STEP_IDS;

export type { InstallStepId };

/** Progress of an install, one event per change; progress is step-level. */
export interface InstallStepEvent {
  readonly step: InstallStepId;
  /** 1-based position of the step. */
  readonly index: number;
  /** Number of steps. */
  readonly total: number;
  /** A human heading for the step, e.g. `ComfyUI v0.40.0 (3541246a) -> E:\...`. */
  readonly label: string;
  /** `running` carries notes in `line`; `skipped` and `done` end the step. */
  readonly state: 'running' | 'done' | 'skipped' | 'failed';
  /** A note: a command about to run, a finding, a uv line, the failure. */
  readonly line?: string;
  /** Set on uv's «Resolved / Prepared / Installed N packages» lines. */
  readonly uv?: { readonly phase: string; readonly count: number };
  /** The bytes of the whole run's downloads so far; set on every event once one is announced. */
  readonly bytes?: InstallBytes;
}

/** One command for the runner. */
export interface CommandSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  /** The complete environment of the child (the runner adds nothing). */
  readonly env: Readonly<Record<string, string>>;
  /** Aborting must stop exactly this child and its descendants, nothing else. */
  readonly signal?: AbortSignal;
  /** Called for every output line while the command runs. */
  readonly onLine?: (stream: 'stdout' | 'stderr', line: string) => void;
}

/** What a finished command left: the exit code and the tails of its output. */
export interface CommandResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Runs a command with no shell. A non-zero exit resolves; a command that cannot start
 * rejects, and an abort rejects with `CANCELLED` after the child tree is gone.
 */
export type RunCommand = (spec: CommandSpec) => Promise<CommandResult>;

/** Everything {@link installEngine} needs; the optional ones default to the real machine. */
export interface InstallOptions {
  /** The engine home (config `paths.engine`): a local drive, never C:. */
  readonly home: string;
  /** Where the tracked engine files are (launch.py, the lock, onart_ops …); may be `home`. */
  readonly resources: string;
  /** uv's cache; see {@link chooseUvCache}. */
  readonly uvCacheDir: string;
  /** The torch build to put in the venv (default `cu130`); a sync passes the build its record names. */
  readonly build?: TorchBuild;
  /** Cancels the install: the running child tree is stopped, the next step never starts. */
  readonly signal?: AbortSignal;
  /** Receives step-level progress. */
  readonly onStep?: (event: InstallStepEvent) => void;
  /** The command runner: the real one spawns with no shell, tests use a fake. */
  readonly run: RunCommand;
  /**
   * The `uv.exe` to run: the one an installed app ships. Absent in the repo's own studio, where `uv` is the one on PATH (and
   * its version is checked); a given one is the app's own and needs no version check.
   */
  readonly uvExe?: string;
  /** The folder of the Visual C++ runtime files an installed app ships; absent in the repo's own studio, which bundles none. */
  readonly vcDir?: string;
  /** The system folder the runtime is looked for in (default `%SystemRoot%\System32`); a test passes a fake one. */
  readonly systemDir?: string;
  /** Where the install gets its Python and packages from: the studio's download chain (rows in «Завантаження»). */
  readonly files?: ActFiles;
  /**
   * The home is a build made aside, a new folder: it is marked as the studio's work before anything else is written there and the
   * mark comes off when `install.json` lands, so a build stopped half-way is found and removed at the next start.
   */
  readonly aside?: boolean;
  /** Only read-only checks run; every change is reported as `would run …` instead. */
  readonly dryRun?: boolean;
  /** The environment children inherit (default `process.env`). */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The user profile folder: where Comfy Desktop and the shared models live (default `os.homedir()`). */
  readonly userHome?: string;
  /** Extra folders the home and the uv cache must stay out of (the configured model roots). */
  readonly protectedRoots?: readonly string[];
  /** The system drive, e.g. `C:` (default `%SystemDrive%`). */
  readonly systemDrive?: string;
  /** False when nothing keeps the home and the uv cache off the system drive (an installed app); default true. */
  readonly guardSystemDrive?: boolean;
  /** Free bytes on a drive such as `E:` (default `fs.statfs`). */
  readonly freeSpace?: (drive: string) => number;
  /** Whether a process id is alive, to tell a stale install lock from a held one. */
  readonly processAlive?: (pid: number) => boolean;
  /** Asks the installed engine for its node list (the `node-list` step); the real one starts a sandbox engine on the CPU. */
  readonly captureNodeList?: CaptureNodeList;
}

/** What {@link installEngine} did. */
export interface InstallOutcome {
  readonly dryRun: boolean;
  /** Each step and whether it did its work or found it done. */
  readonly steps: readonly { readonly id: InstallStepId; readonly state: 'done' | 'skipped' }[];
}
