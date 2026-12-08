import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { AppError, DOOR_REFUSAL, queueHasWork, STUDIO_AT_WORK } from '@onart/contracts';
import { makeManageEnvironment } from '@onart/core';
import {
  chooseUvCache,
  installEngine,
  lockSha256,
  makeBuildTrash,
  makeCommandRunner,
  pruneOwnUvCache,
  readEnginePins,
  recordedPacksOf,
  systemClock,
  TORCH_BUILDS,
} from '@onart/infra';

import { buildsInEngines, placeBuild, trashBuild } from './engine-build-place.ts';
import { engineHomeOf, installedEngine } from './engine-home.ts';
import { downloadsOf, withHome } from './environment-facts.ts';
import { followPin } from './environment-follow.ts';
import { llamaCarry, switchTo } from './environment-switch.ts';
import { modelRoots } from './model-roots.ts';
import { gateInstall } from './settings-engine.ts';
import { listInRoot } from './shared-engines.ts';

import type { BuildPlace, BuildPlaceContext } from './engine-build-place.ts';
import type { StudioConfig } from './config.ts';
import type { EngineSetup } from './engines.ts';
import type { WiredLlm } from './llm-runtime.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { SettingsStore } from './settings.ts';
import type { OldBuilds } from './old-builds.ts';
import type { EngineHooks } from './settings-moves.ts';
import type {
  ActFiles,
  BuildTrash,
  EventBus,
  InstallOutcome,
  InstallRun,
  ManageEnvironment,
  ReadHardware,
  Scheduler,
} from '@onart/core';
import type {
  EnvironmentEngine,
  EnvironmentStatus,
  LlamaEngine,
  TorchBuild,
} from '@onart/contracts';
import type { InstallOptions } from '@onart/infra';
import type { Logger } from 'pino';

/**
 * What a test swaps in the installer: the command runner (a fake machine instead of git, uv and
 * Python), the uv cache, the machine facts and the trash of builds (instead of the Recycle Bin). Without them the real ones are used.
 */
export type InstallOverrides = Partial<
  Pick<
    InstallOptions,
    'run' | 'uvCacheDir' | 'userHome' | 'env' | 'freeSpace' | 'processAlive' | 'systemDrive'
  >
> & { readonly trash?: BuildTrash | undefined };

/** What the environment procedures are built from. */
export interface EnvironmentContext {
  /**
   * The settings: `config()` is the config now in force, read at each call (`paths.engine` moves the engine home live), and
   * `moveEngineQuietly` writes `paths.engine` when an update puts the engine it built in use.
   */
  settings: Pick<SettingsStore, 'config' | 'moveEngineQuietly'>;
  /** Where the engine home and the tracked engine files (the resources) are. */
  layout: RuntimeLayout;
  /** The engine slot to swap, the engine's status to check. */
  setup: EngineSetup;
  scheduler: Scheduler;
  bus: EventBus;
  log: Logger;
  /** Names the torch build a first install gets (a read of the PC) and is told when a run ends. */
  hardware: Pick<ReadHardware, 'pick' | 'report'>;
  /**
   * llama-server's side: its state is read at every status the procedures answer and kept for the events between; its download and
   * update answer `environment.install | sync | cancel` with `engine: 'llama'`, and its news and its wait for ComfyUI's install are bound here.
   */
  llama?: Pick<WiredLlm, 'engine' | 'update' | 'link'> | undefined;
  /** The acts' file source over the studio's download chain: the installs' archives, zips and packages come through it. */
  files?: ActFiles | undefined;
  overrides?: InstallOverrides | undefined;
  /** Whether an installed engine behind the app's pin updates by itself; only the real studio says yes (`followEnginePin`). */
  followPin?: boolean | undefined;
  /** Where the build an update replaced is handed to go once the new one has started well; absent, nothing goes by itself here. */
  oldBuilds?: OldBuilds | undefined;
}

/** Engine states in which its process is alive (or on the way): an install must not touch its venv. */
const LIVE_STATES = new Set(['starting', 'loading', 'ready', 'stopping']);

/** The engine slot's reason while the installer works; a job that needs ComfyUI gets it as the error. */
const SUSPENDED = 'the engine environment is being installed or updated: try again when it is done';

/** Why the engine must not be touched while the queue has work, as a human line; undefined when the queue is idle. */
const queueBusyReason = (scheduler: Scheduler): string | undefined =>
  queueHasWork(scheduler.status()) ? STUDIO_AT_WORK : undefined;

/**
 * Why the engine folder must not move while an install or sync works (it holds the slot suspended for the install), as a human
 * line; undefined when none runs. The stand-in of an engine that is not installed is suspended too, but nothing works on it: the
 * folder may move to one that has an install.
 */
const installBusyReason = (setup: EngineSetup): string | undefined => {
  const entry = setup.registry.get('comfy');
  const installing =
    entry?.suspended !== undefined &&
    (entry.suspendedReason ?? DOOR_REFUSAL.engineInstalling) === DOOR_REFUSAL.engineInstalling;
  return installing
    ? 'the engine is being installed or updated: wait for it to finish, then try again'
    : undefined;
};

/** Whether an install, update or sync of either engine works now: the builds beside the one in force are then being made. */
export const engineWorks = (context: Pick<EnvironmentContext, 'setup' | 'llama'>): boolean =>
  installBusyReason(context.setup) !== undefined || context.llama?.update.running() === true;

/**
 * Why nothing that swaps what the studio stands on (the engine folder) may happen now, as a human line: a job or a
 * helper call runs or waits, or the engine is being installed; undefined when the studio is at rest.
 */
export const workReason = (setup: EngineSetup, scheduler: Scheduler): string | undefined =>
  queueBusyReason(scheduler) ?? installBusyReason(setup);

/** Why an install must not start while the engine or the queue is busy, as a human line. */
const busyReason = (setup: EngineSetup, scheduler: Scheduler): string | undefined =>
  LIVE_STATES.has(setup.status().state)
    ? 'the engine is running: stop it first (onart free --stop), then try again'
    : queueBusyReason(scheduler);

/** The install record as core reads it; a missing or unreadable record is "nothing installed". */
const readInstalled = async (home: string) => {
  const install = await installedEngine(home);
  return install === undefined
    ? undefined
    : {
        version: install.comfyuiTag,
        commit: install.comfyuiCommit,
        packs: install.packs,
        lock: install.lockSha256,
        build: install.torch.build,
        ...(install.torch.device === null ? { cpu: true } : {}),
      };
};

/**
 * What the app pins for `build`, read from the files in the resources at each call (the studio may have started before a land
 * changed them): ComfyUI's tag and commit and the packs from the pins file, the lock's sha256. Undefined when the app ships no
 * lock for the build or no usable pins, so there is nothing to compare with.
 */
const shipped = async (resources: string, build: TorchBuild) => {
  const lock = join(resources, TORCH_BUILDS[build].lock);
  if (!existsSync(lock)) return undefined;
  const pins = await readEnginePins(resources).catch(() => undefined);
  return pins === undefined
    ? undefined
    : {
        version: pins.comfyui.tag,
        commit: pins.comfyui.commit,
        lock: await lockSha256(lock),
        packs: recordedPacksOf(pins),
      };
};

/**
 * The torch build a run puts in the venv: a sync keeps the build its record names (the packages change, the build does not);
 * a first install takes the build the PC's hardware gets, read afresh.
 */
export const buildOfRun = async (
  home: string,
  hardware: EnvironmentContext['hardware'],
): Promise<TorchBuild> => {
  const present = await installedEngine(home);
  return present === undefined ? (await hardware.pick()).build : present.torch.build;
};

/** The drive the guards keep the install off: the test's, else the config's (none for an installed app). */
const driveToGuard = (config: StudioConfig, overrides: InstallOverrides | undefined) =>
  overrides?.systemDrive ?? config.guardedDrive;

/** uv's cache: the override, else `UV_CACHE_DIR` when it is off the guarded drive, else inside the home. */
const uvCacheOf = (
  overrides: InstallOverrides | undefined,
  home: string,
  guarded: string | undefined,
): string => overrides?.uvCacheDir ?? chooseUvCache(process.env.UV_CACHE_DIR, home, guarded).dir;

/** The installer's options for this studio: the layout's home and resources, the real runner unless overridden. */
export const installOptions = (context: EnvironmentContext): InstallOptions => {
  const { layout, overrides } = context;
  const config = context.settings.config();
  const home = resolve(engineHomeOf(config, layout));
  const guarded = driveToGuard(config, overrides);
  return {
    uvCacheDir: uvCacheOf(overrides, home, guarded),
    run: makeCommandRunner(),
    ...(layout.uvExe === undefined ? {} : { uvExe: layout.uvExe }),
    ...(layout.vcDir === undefined ? {} : { vcDir: layout.vcDir }),
    ...(context.files === undefined ? {} : { files: context.files }),
    ...overrides,
    home,
    resources: resolve(layout.engineResources),
    protectedRoots: modelRoots(config),
    guardSystemDrive: guarded !== undefined,
    ...(guarded === undefined ? {} : { systemDrive: guarded }),
  };
};

/** What the place of a new build is judged and found by, for this studio. */
const placeContextOf = (context: EnvironmentContext, log: Logger): BuildPlaceContext => ({
  settings: context.settings,
  layout: context.layout,
  log,
  trash: context.overrides?.trash ?? makeBuildTrash(),
  read: readInstalled,
  shipped: (torch) => shipped(resolve(context.layout.engineResources), torch),
});

/** Runs one act of a build's attempt; when it fails, a build the attempt made goes to the trash at once and the failure stands. */
const attempt = async (
  place: BuildPlace,
  context: BuildPlaceContext,
  act: () => Promise<unknown>,
): Promise<void> => {
  try {
    await act();
  } catch (error) {
    if (place.made) {
      await trashBuild(context, place.home);
    }
    throw error;
  }
};

/**
 * The run of a build in a folder of its own (an update, or the first install into an Onart folder's `engines`): the place is judged and
 * a finished build of the same identity taken (see {@link placeBuild}), else the pinned engine is built there; the engine in use is not
 * touched until the build passed. The outcome puts it in use; a build this attempt made that fails, or cannot be put in use, goes to
 * the trash. The engine that was in use goes once the new one has started well, when it was an engine.
 */
const buildElsewhere = async (
  context: EnvironmentContext,
  run: Pick<InstallRun, 'signal' | 'onStep'> & { aside: boolean },
  log: Logger,
): Promise<InstallOutcome> => {
  const options = installOptions(context);
  const build = await buildOfRun(options.home, context.hardware);
  const placing = placeContextOf(context, log);
  const place = await placeBuild(placing, options.home, build);
  const { home } = place;
  if (place.made) {
    log.info({ home, inUse: options.home, build }, 'engine update started');
    await attempt(place, placing, () =>
      installEngine({
        ...options,
        home,
        build,
        signal: run.signal,
        onStep: run.onStep,
        aside: true,
      }),
    );
    await pruneOwnUvCache(options, [options.home, home]);
    log.info({ home, build }, 'engine update built');
  }
  return {
    adopt: async () => {
      const carry = llamaCarry(context, { from: options.home, to: home }, log);
      await attempt(place, placing, () => switchTo(home, { context, ...run, carry }));
      log.info({ home }, 'engine update in use');
      if (run.aside) {
        // the build he had goes once the new one has started well: its first `ready`, whenever a job or a call starts it
        context.oldBuilds?.afterReady({
          engine: 'comfy',
          folder: options.home,
          newIsInForce: () =>
            resolve(engineHomeOf(context.settings.config(), context.layout)).toLowerCase() ===
            home.toLowerCase(),
        });
      }
    },
  };
};

/** Why ComfyUI's install waits while llama.cpp is downloaded or updated. */
const LLAMA_BUSY =
  'llama.cpp is being downloaded or updated: wait for it to finish, then try again';

/**
 * What the environment procedures take and answer: ComfyUI's, and llama.cpp's with `engine: 'llama'` (its download is `install`, its
 * update `sync`). Every answer is the environment status, whose `llama` is llama-server's state.
 */
export interface EnvironmentProcedures {
  status(): Promise<EnvironmentStatus>;
  install(engine?: EnvironmentEngine): Promise<EnvironmentStatus>;
  sync(engine?: EnvironmentEngine): Promise<EnvironmentStatus>;
  cancel(engine?: EnvironmentEngine): Promise<EnvironmentStatus>;
  /** Studio shutdown: ends both engines' runs. */
  stop(): Promise<void>;
}

/**
 * Adds llama.cpp's acts to the environment: the procedures route by `engine`, and llama.cpp's news (each step, the end) goes out as
 * the `environment.status` event in the order it happened. It also tells llama.cpp to wait for ComfyUI's install, as ComfyUI's waits
 * for its update (one engine at a time).
 */
const withLlama = (
  environment: ManageEnvironment,
  context: Pick<EnvironmentContext, 'llama' | 'setup' | 'oldBuilds' | 'files'> & {
    bus: EventBus;
    log: Logger;
  },
  remember: (state: LlamaEngine) => void,
): EnvironmentProcedures => {
  const { llama, bus } = context;
  if (llama !== undefined) {
    llama.link.switched = (folder) => {
      context.oldBuilds?.afterReady({ engine: 'llama', folder, newIsInForce: () => true });
    };
    let news: Promise<void> = Promise.resolve();
    llama.link.announce = (state) => {
      remember(state);
      news = news.then(async () => {
        try {
          bus.publish({ type: 'environment.status', data: await environment.status() });
        } catch (error) {
          context.log.error({ err: error }, 'llama.cpp’s news could not be published');
        }
      });
    };
    llama.link.exclusive = () => installBusyReason(context.setup);
    llama.link.files = context.files;
  }
  const acting = (
    engine: EnvironmentEngine | undefined,
    own: (manage: NonNullable<typeof llama>['update']) => Promise<unknown>,
    comfy: () => Promise<EnvironmentStatus>,
  ): Promise<EnvironmentStatus> => {
    if (engine !== 'llama') {
      return comfy();
    }
    if (llama === undefined) {
      return Promise.reject(
        new AppError('INVALID_INPUT', 'this studio has no llama.cpp to act on'),
      );
    }
    return own(llama.update).then(() => environment.status());
  };
  return {
    status: () => environment.status(),
    install: (engine) =>
      acting(
        engine,
        (manage) => manage.start('install'),
        () => environment.install(),
      ),
    sync: (engine) =>
      acting(
        engine,
        (manage) => manage.start('sync'),
        () => environment.sync(),
      ),
    cancel: (engine) =>
      acting(
        engine,
        (manage) => manage.cancel(),
        () => environment.cancel(),
      ),
    stop: async () => {
      await llama?.update.stop();
      await environment.stop();
    },
  };
};

/**
 * The environment procedures: `installEngine` on the layout's engine home and
 * resources with the real command runner, driven by core's state machine. A run is refused while
 * the engine runs or a job runs or waits; the engine slot is suspended while it works and reloaded
 * from `install.json` when it ends, so `system.status` shows the new engine with no restart. llama.cpp's own download and update
 * (`llama`) run beside it, one engine at a time.
 */
export const buildEnvironment = (context: EnvironmentContext): EnvironmentProcedures => {
  const { setup, scheduler, log, hardware, llama } = context;
  const engineLog = log.child({ module: 'engine' });
  // the engine folder is the config's at each call: a move of `paths.engine` is followed, never a restart's
  const homeNow = (): string => resolve(engineHomeOf(context.settings.config(), context.layout));
  const { bus, answered, remember } = withHome(context.bus, homeNow, {
    llama: llama?.engine,
    download: () =>
      downloadsOf(resolve(context.layout.engineResources), () => buildOfRun(homeNow(), hardware)),
  });
  const comfy = makeManageEnvironment({
    bus,
    clock: systemClock,
    readInstalled: () => readInstalled(homeNow()),
    shipped: (build) => shipped(resolve(context.layout.engineResources), build),
    install: async ({ aside, signal, onStep }) => {
      if (aside || (await buildsInEngines(homeNow()))) {
        return buildElsewhere(context, { aside, signal, onStep }, engineLog);
      }
      const options = installOptions(context);
      const build = await buildOfRun(options.home, hardware);
      engineLog.info({ home: options.home, build }, 'engine install started');
      await installEngine({ ...options, build, signal, onStep });
      await pruneOwnUvCache(options);
      engineLog.info({ home: options.home, build }, 'engine install finished');
      return undefined;
    },
    busy: () => (llama?.update.running() === true ? LLAMA_BUSY : busyReason(setup, scheduler)),
    suspend: async () => {
      // Through the scheduler, so it forgets the old engine and its loaded model; a crashed engine
      // that will not stop must not block the install.
      await scheduler.stopEngines().catch((error: unknown) => {
        engineLog.warn({ err: error }, 'stopping the engines before the install failed');
      });
      await setup.comfy?.suspend(SUSPENDED);
    },
    resume: async () => {
      await setup.comfy?.reload();
      // the budget models are judged against follows the engine now installed
      await hardware.report();
    },
    onFailure: (error) => {
      engineLog.error({ err: error }, 'engine install failed');
    },
  });
  if (context.followPin === true) followPin(comfy, context); // an engine behind the app's pin updates by itself once the studio is quiet
  return withLlama(answered(gateInstall(comfy, context.settings)), { ...context, bus }, remember);
};

/**
 * What a move of `paths.engine` does to the running studio (the engine folder is live): refused while a job or a helper call
 * runs or waits and while an install or sync works; otherwise the engines stop, the slot reads the install of the new folder and the clients hear the environment's
 * new state. Nothing in either folder is touched. A reload that fails is logged: the folder is already stored.
 * The extra start flags (`engine.flags`) are read from the slot; when they change, a running engine that holds no model is stopped
 * (the next job starts it with them), one that holds a model or works is left as it is: a setting unloads nothing, and the
 * flags reach its next start.
 */
export const engineFolderHooks = (
  environment: Pick<ManageEnvironment, 'status'>,
  context: Pick<
    EnvironmentContext,
    'setup' | 'scheduler' | 'bus' | 'log' | 'settings' | 'layout'
  > & {
    /** Whether the engine holds a model now (a fresh reading); a reading that fails counts as holding. */
    engineHolds: () => Promise<boolean>;
  },
): EngineHooks => {
  const { setup, scheduler, bus } = context;
  const engineLog = context.log.child({ module: 'engine' });
  return {
    busy: () => workReason(setup, scheduler),
    changed: async () => {
      try {
        await scheduler.stopEngines();
        await setup.comfy?.reload();
        await listInRoot(context);
        bus.publish({ type: 'environment.status', data: await environment.status() });
      } catch (error) {
        engineLog.error({ err: error }, 'switching to the new engine folder failed');
      }
    },
    flags: {
      known: () => setup.comfy?.flags().known(),
      started: () => setup.comfy?.flags().started() ?? null,
      memoryPending: () => setup.comfy?.flags().memoryPending?.() ?? false,
      changed: async () => {
        if (setup.comfy?.flags().started() == null) {
          return; // it does not run: its next start reads the flags
        }
        try {
          // read in the lane's turn: an act before it may be bringing a part in, and a setting unloads nothing
          await scheduler.stopEnginesIf(async () => !(await context.engineHolds()));
        } catch (error) {
          // a job runs or waits, the studio stops, or the reading failed: the engine goes on with its flags until it stops by itself
          if (
            error instanceof AppError &&
            (error.code === 'CONFLICT' || error.code === 'CANCELLED')
          ) {
            engineLog.info({ err: error }, 'the engine keeps its start flags until its next start');
          } else {
            // a stop that failed shows in the engine's own status too
            engineLog.error(
              { err: error },
              'the engine could not be stopped to take its new flags',
            );
          }
        }
      },
    },
  };
};
