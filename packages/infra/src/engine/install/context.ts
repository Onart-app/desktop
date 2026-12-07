import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { AppError, DEFAULT_TORCH_BUILD } from '@onart/contracts';

import { makeByteMeter } from './byte-meter.ts';
import { failureKindOfOutput } from './failure.ts';
import { driveOf, shown, withEnv } from './helpers.ts';
import { engineLayout } from './layout.ts';
import { NODE_LIST_FILE } from './node-list.ts';
import { PYTHON_VERSION, TORCH_BUILDS } from './pins.ts';
import { removeInstallRecord } from './record.ts';
import { INSTALL_STEPS } from './types.ts';
import { parseUvDownload, parseUvProgress } from './uv-progress.ts';

import type { ByteMeter, ByteTally } from './byte-meter.ts';
import type { EnginePins } from './engine-pins.ts';
import type { EngineLayout } from './layout.ts';
import type { TorchBuildSpec } from './pins.ts';
import type { TorchBuild } from '@onart/contracts';
import type { CommandSpec, InstallOptions, InstallStepEvent, InstallStepId } from './types.ts';

/** What the steps learn along the way. */
export interface InstallState {
  /** True once a step changed (or, in a dry run, would change) the environment. */
  changed: boolean;
  /**
   * True while a source is fetched into a home whose record still says what the home holds (a pinned pack the home lacks): a
   * change then neither drops `install.json` nor counts as {@link InstallState.changed}, so a fetch that fails costs nothing.
   */
  recordHeld: boolean;
  /** True once the home holds something its record does not name (a pack added in place): the record and the node list are made again. */
  recordStale: boolean;
  /** `<home>\install.json` as it was when the install began; undefined when none. */
  record: Record<string, unknown> | undefined;
  /** `uv --version`, as printed (absent for the app's own uv, whose version is not checked). */
  uv: string | undefined;
  /** The engine's pinned sources, read by the checks (undefined before them). */
  pins: EnginePins | undefined;
  /** The torch report of this run, with the build it was made for and the device it ran on (null: none). */
  torch: Record<string, unknown> | undefined;
}

/** The services a step uses; built once per {@link installEngine} call. */
export interface InstallContext {
  readonly home: string;
  readonly resources: string;
  readonly uvCacheDir: string;
  readonly layout: EngineLayout;
  /** The torch build this install puts in the venv, and its row of {@link TORCH_BUILDS}. */
  readonly build: TorchBuild;
  readonly torch: TorchBuildSpec;
  /** The uv to run: the app's own `uv.exe` when it ships one, else `uv` on PATH. */
  readonly uv: string;
  /** The pinned sources the checks read; an internal error when a step asks before them. */
  readonly pinned: () => EnginePins;
  readonly env: Readonly<Record<string, string>>;
  readonly dryRun: boolean;
  readonly userHome: string;
  /** The drive nothing goes on, e.g. `C:`; undefined when this install keeps no such guard (an installed app). */
  readonly systemDrive: string | undefined;
  readonly options: InstallOptions;
  readonly state: InstallState;
  /** Step heading for the CLI and the wizard. */
  readonly label: (step: InstallStepId) => string;
  /** Emits one progress event. */
  readonly emit: (
    step: InstallStepId,
    state: InstallStepEvent['state'],
    line?: string,
    uv?: InstallStepEvent['uv'],
  ) => void;
  /** Emits a note of a running step. */
  readonly note: (step: InstallStepId, line: string) => void;
  /** The bytes of this run's downloads: a download is announced, reports what arrived, ends; each move reaches `onStep`. */
  readonly bytes: ByteMeter;
  /** Runs a command that changes something; a dry run only reports it. Throws on failure. */
  readonly exec: (
    step: InstallStepId,
    command: string,
    args: readonly string[],
    cwd?: string,
  ) => Promise<void>;
  /** Runs a read-only command (also in a dry run); its trimmed stdout, or undefined on failure. */
  readonly probe: (command: string, args: readonly string[]) => Promise<string | undefined>;
  /**
   * A tracked engine file as the install sees it: the home's copy, or in a dry run (which
   * copies nothing) the resources' copy that the real run would put there.
   */
  readonly file: (name: string) => string;
  /** Called before the first change: drops install.json so a half-done change never looks done. */
  readonly beginChange: () => Promise<void>;
  /** Throws `CANCELLED` once the signal is aborted. */
  readonly checkAbort: () => void;
}

/**
 * The environment of every child, uv's included (the one place it is built): uv, Python, temp files and caches stay under
 * the root. uv keeps its managed Pythons, tools and user config under `%APPDATA%\uv` unless told otherwise, so those folders
 * are named one by one and `APPDATA` itself points into the home: a uv path nobody named still writes inside the root.
 */
const childEnv = (
  base: Readonly<Record<string, string | undefined>>,
  layout: EngineLayout,
  uvCacheDir: string,
): Record<string, string> => {
  const sameDrive = driveOf(layout.home) === driveOf(uvCacheDir);
  const userState = join(layout.cacheDir, 'uv-user');
  return withEnv(base, {
    UV_CACHE_DIR: uvCacheDir,
    UV_PYTHON_INSTALL_DIR: layout.pythonDir,
    UV_TOOL_DIR: join(userState, 'tools'),
    UV_PYTHON_BIN_DIR: join(userState, 'bin'),
    APPDATA: userState,
    XDG_DATA_HOME: join(userState, 'data'),
    XDG_CONFIG_HOME: join(userState, 'config'),
    UV_PYTHON_PREFERENCE: 'only-managed',
    UV_PYTHON_INSTALL_REGISTRY: '0',
    UV_PYTHON_INSTALL_BIN: '0',
    UV_NO_CONFIG: '1',
    UV_NO_PROGRESS: '1',
    UV_LINK_MODE: sameDrive ? 'hardlink' : 'copy',
    TEMP: layout.tmpDir,
    TMP: layout.tmpDir,
    TMPDIR: layout.tmpDir,
    HF_HOME: layout.hfDir,
    HF_HUB_OFFLINE: '1',
    HF_HUB_DISABLE_TELEMETRY: '1',
    DO_NOT_TRACK: '1',
    NO_ALBUMENTATIONS_UPDATE: '1',
    XDG_CACHE_HOME: layout.cacheDir,
    CUDA_CACHE_PATH: join(layout.cacheDir, 'nv'),
    TRANSPARENT_BACKGROUND_FILE_PATH: layout.cacheDir,
    VIRTUAL_ENV: undefined,
    CONDA_PREFIX: undefined,
    PYTHONPATH: undefined,
    PYTHONHOME: undefined,
  });
};

const labels = (
  layout: EngineLayout,
  torch: TorchBuildSpec,
  pins: EnginePins | undefined,
): Record<InstallStepId, string> => ({
  preflight: 'checks',
  resources: `engine files -> ${layout.home}`,
  checkout: `ComfyUI ${pins === undefined ? '' : `${pins.comfyui.tag} (${pins.comfyui.commit.slice(0, 8)}) `}-> ${layout.comfyDir}`,
  python: `Python ${PYTHON_VERSION} -> ${layout.pythonDir}`,
  venv: `venv -> ${layout.venvDir}`,
  lock: `lock -> ${join(layout.home, torch.lock)}`,
  packages: 'packages -> venv (uv pip sync, hashes required)',
  'model-paths': `model paths -> ${layout.modelPaths}`,
  torch: torch.verifyLabel,
  'node-list': `node list -> ${join(layout.home, NODE_LIST_FILE)}`,
  record: `record -> ${layout.installRecord}`,
});

const failureMessage = (command: string, code: number, stderr: string): string => {
  const tail = stderr.trim().split(/\r?\n/).slice(-8).join('\n').slice(-1000);
  const head = `${command} failed, exit code ${String(code)}`;
  return tail === '' ? head : `${head}:\n${tail}`;
};

/** The parts of the context the command helpers build on. */
type Base = Pick<
  InstallContext,
  'options' | 'env' | 'dryRun' | 'emit' | 'checkAbort' | 'beginChange' | 'bytes'
>;

/** `exec` (changes, reported or in a dry run only announced) and `probe` (read-only). */
const makeCommands = (base: Base): Pick<InstallContext, 'exec' | 'probe'> => {
  const { options, env, dryRun, emit, bytes } = base;
  const spec = (command: string, args: readonly string[], cwd: string): CommandSpec => ({
    command,
    args,
    cwd,
    env,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  return {
    exec: async (step, command, args, cwd = options.home) => {
      base.checkAbort();
      await base.beginChange();
      emit(step, 'running', `${dryRun ? 'would run' : '>'} ${shown(command, args)}`);
      if (dryRun) return;
      const result = await options.run({
        ...spec(command, args, cwd),
        onLine: (_stream, line) => {
          const uv = parseUvProgress(line);
          if (uv !== undefined) emit(step, 'running', line.trim(), uv);
          const file = parseUvDownload(line);
          if (file?.kind === 'start') bytes.announce(step, file.name, file.bytes);
          if (file?.kind === 'end') bytes.finish(step, file.name);
        },
      });
      if (result.code === 0) bytes.settle(step);
      if (result.code !== 0) {
        const why = failureKindOfOutput(`${result.stderr}\n${result.stdout}`);
        throw new AppError('ENGINE_FAILED', failureMessage(command, result.code, result.stderr), {
          details: {
            kind: 'other',
            step,
            command,
            exitCode: result.code,
            ...(why === undefined ? {} : { why }),
          },
        });
      }
    },
    probe: async (command, args) => {
      base.checkAbort();
      // The home may not exist yet; the resources always do.
      try {
        const result = await options.run(spec(command, args, options.resources));
        return result.code === 0 ? result.stdout.trim() : undefined;
      } catch (error) {
        if (error instanceof AppError && error.code === 'CANCELLED') throw error;
        return undefined; // a command that cannot start is a command that is not there
      }
    },
  };
};

/** Builds the context of one install from its options. */
export const makeInstallContext = (options: InstallOptions): InstallContext => {
  const layout = engineLayout(options.home);
  const env = childEnv(options.env ?? process.env, layout, options.uvCacheDir);
  const dryRun = options.dryRun === true;
  const build = options.build ?? DEFAULT_TORCH_BUILD;
  const torch = TORCH_BUILDS[build];
  const heading = (step: InstallStepId): string => labels(layout, torch, state.pins)[step];
  const state: InstallState = {
    changed: false,
    recordHeld: false,
    recordStale: false,
    record: undefined,
    uv: undefined,
    pins: undefined,
    torch: undefined,
  };
  const counted = makeByteMeter((step) => {
    emit(step, 'running');
  });
  const tally: ByteTally = counted.tally;
  const emit: InstallContext['emit'] = (step, stepState, line, uv) => {
    const bytes = tally.snapshot();
    options.onStep?.({
      step,
      index: INSTALL_STEPS.indexOf(step) + 1,
      total: INSTALL_STEPS.length,
      label: heading(step),
      state: stepState,
      ...(line === undefined ? {} : { line }),
      ...(uv === undefined ? {} : { uv }),
      ...(bytes === undefined ? {} : { bytes }),
    });
  };
  const checkAbort = (): void => {
    if (options.signal?.aborted === true) {
      throw new AppError('CANCELLED', 'the engine install was cancelled');
    }
  };
  const beginChange = async (): Promise<void> => {
    if (state.recordHeld) return;
    state.changed = true;
    if (!dryRun) await removeInstallRecord(layout.installRecord);
  };
  return {
    home: options.home,
    resources: options.resources,
    uvCacheDir: options.uvCacheDir,
    layout,
    build,
    torch,
    uv: options.uvExe ?? 'uv',
    pinned: () => {
      if (state.pins === undefined)
        throw new AppError('INTERNAL', 'the pins are read by the checks first');
      return state.pins;
    },
    env,
    dryRun,
    userHome: options.userHome ?? homedir(),
    systemDrive:
      options.guardSystemDrive === false
        ? undefined
        : (options.systemDrive ?? process.env.SystemDrive ?? 'C:').toUpperCase(),
    options,
    state,
    label: heading,
    emit,
    note: (step, line) => {
      emit(step, 'running', line);
    },
    bytes: counted.meter,
    ...makeCommands({ options, env, dryRun, emit, checkAbort, beginChange, bytes: counted.meter }),
    beginChange,
    file: (name) =>
      dryRun && existsSync(join(options.resources, name))
        ? join(options.resources, name)
        : join(options.home, name),
    checkAbort,
  };
};
