import { makeUpdateAct, makeUpdateState } from '@onart/core';
import {
  GITHUB_API_BASE,
  makeGithubReleaseFeed,
  makeInstallerStore,
  makeUpdateRecord,
  systemClock,
  systemTimers,
  takeUpdateCopies,
  updatesFolderOf,
} from '@onart/infra';

import { chainDownloads } from './model-download-queue.ts';
import { updateRepoOf } from './settings-update.ts';
import { followEngineStep } from './update-engine-step.ts';
import { makeUpdateWork } from './update-work.ts';

import type { EnvironmentProcedures } from './environment.ts';
import type { UpdateRoutes } from './rpc/update-router.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { StudioConfig } from './config.ts';
import type { ActDownloads } from './act-downloads.ts';
import type { ChainQueues } from './model-download-queue.ts';
import type { SettingsStore } from './settings.ts';
import type { UpdateWorkSources } from './update-work.ts';
import type {
  EventBus,
  ReleaseFeed,
  Timers,
  UpdateCopies,
  UpdateGate,
  UpdateInstallers,
  UpdateWork,
} from '@onart/core';
import type { StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

/** The door that reads the release repository: the feed. */
export interface UpdateDoors {
  readonly feed: ReleaseFeed;
  /** Where the installer comes from and is checked; the data folder's updates folder over GitHub unless a world brings its own. */
  readonly installers?: UpdateInstallers | undefined;
  /** The copies taken before the stop; the database's and the config's own unless a world brings its own. */
  readonly copies?: UpdateCopies | undefined;
}

/** The variable that points the release API at another address, for a proof run that serves a release from this PC. */
export const UPDATE_API_VARIABLE = 'ONART_UPDATE_API';

/**
 * The release API's address: the variable's when it is set to an `https` address or one on this PC (`http://127.0.0.1:<port>`),
 * else GitHub's. It is set by a proof run only; no package sets it, and any other address is ignored.
 */
export const updateApiBase = (env: Readonly<Record<string, string | undefined>>): string => {
  const given = env[UPDATE_API_VARIABLE];
  if (given === undefined) {
    return GITHUB_API_BASE;
  }
  try {
    const { protocol, hostname, origin } = new URL(given);
    return protocol === 'https:' || (protocol === 'http:' && hostname === '127.0.0.1')
      ? origin
      : GITHUB_API_BASE;
  } catch {
    return GITHUB_API_BASE;
  }
};

/**
 * The real door of the user's own studio (`main.ts`): GitHub's releases, for the installed app only. A process started with `--port`
 * is a test's, an agent's or a world's studio and gets none, so it never calls GitHub; the copy run from the repository (dev) gets
 * none either: it takes every build as it is made and could only offer an update it cannot install.
 */
export const productionUpdate = (
  config: Pick<StudioConfig, 'portPinned'>,
  layout: Pick<RuntimeLayout, 'mode'>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): UpdateDoors | undefined =>
  config.portPinned || layout.mode !== 'packaged'
    ? undefined
    : { feed: makeGithubReleaseFeed({ base: updateApiBase(env) }) };

/** What a studio with no door knows of releases: nothing can be reached, so a check answers «offline» and none runs by itself. */
const NO_FEED: ReleaseFeed = {
  latest: () => Promise.resolve({ kind: 'unreachable' }),
  byTag: () => Promise.resolve({ kind: 'unreachable' }),
};

/** The update state, wired: its routes, and the stop that goes with the studio's. */
export interface WiredUpdate {
  readonly routes: UpdateRoutes;
  /** Ends the daily check and the act's run, and waits for them. */
  stop(): Promise<void>;
}

/** What {@link buildUpdate} is built from. */
export interface UpdateContext {
  readonly settings: Pick<SettingsStore, 'config'>;
  readonly layout: Pick<RuntimeLayout, 'version'>;
  readonly config: Pick<StudioConfig, 'dataDir'>;
  /** The open database: the update's copy is taken from it, under its own lock. */
  readonly database: Pick<StudioDatabase, 'db'>;
  readonly bus: EventBus;
  readonly log: Logger;
  /** The door the router's submits, helper calls and session frames pass; the act closes it while it copies and stops. */
  readonly updating: UpdateGate;
  /** The built router: what holds the studio's work is read from its queue, its download queues and its anonymous session. */
  readonly router: ChainQueues & {
    /** The acts' files on the chain: the update's installers come through them. */
    readonly actDownloads: Pick<ActDownloads, 'files' | 'downloads'>;
    readonly getQueueStatus: UpdateWorkSources['queue'];
    /** The engine's install: its steps are the act's last after an update. */
    readonly environment: Pick<EnvironmentProcedures, 'status'>;
    readonly anonymous: {
      status(): Promise<{ readonly active: boolean; readonly unsaved: number }>;
    };
  };
  /** Whether an engine install, update or sync works now; absent, none does. */
  readonly engineBusy?: (() => boolean) | undefined;
  /** Real timers unless a test moves time by hand. */
  readonly timers?: Timers | undefined;
  /** The release repository's door; absent, the studio checks nothing by itself. */
  readonly update?: UpdateDoors | undefined;
  /** Set when this start was the first of a new version after an update: the row says «updated». */
  readonly updated?: { readonly from: string; readonly to: string } | undefined;
}

/** The copies of the studio's own database (taken under its lock) and its config, as the act takes them before the stop. */
const copiesOf = (database: UpdateContext['database'], dataDir: string): UpdateCopies => ({
  take: (version) =>
    Promise.try(() => {
      takeUpdateCopies(database.db, dataDir, version);
    }),
});

/**
 * What holds the studio's work, read from its queue, its download queues, its engine install and its anonymous session (one that
 * holds frames: a restart would end it, so the update waits for the user to close or save it).
 */
const workOf = (
  router: UpdateContext['router'],
  engineBusy: (() => boolean) | undefined,
  updating: UpdateGate,
): UpdateWork =>
  makeUpdateWork({
    arriving: () => updating.inFlight(),
    queue: router.getQueueStatus,
    // the update's own files are no work it waits for: they are its own
    downloads: () => chainDownloads(router).filter((file) => file.catalog !== 'update').length,
    engineBusy: engineBusy ?? (() => false),
    session: async () => {
      const session = await router.anonymous.status();
      return session.active && session.unsaved > 0;
    },
  });

/** The act's state as `update.status` shows it: a studio making way for another copy of Onart says `stopping` too, so the app window closes with it. */
const actOf = (updating: UpdateGate, act: Pick<ReturnType<typeof makeUpdateAct>, 'state'>) => {
  const reason = updating.madeWay();
  return reason === undefined ? act.state() : ({ state: 'stopping', reason } as const);
};

/** Asks the state to check again when the settings change the release repository (live: no restart). */
const followRepository = (
  settings: UpdateContext['settings'],
  bus: UpdateContext['bus'],
  state: Pick<ReturnType<typeof makeUpdateState>, 'sourceChanged'>,
): void => {
  let known = updateRepoOf(settings.config());
  bus.subscribe((event) => {
    const repo = updateRepoOf(settings.config());
    if (event.type === 'settings.changed' && known !== repo) {
      known = repo;
      state.sourceChanged();
    }
  });
};

/** The procedures of `update`: the state's reads and the act's apply and cancel, each answering the state. */
const routesOf = (
  act: Pick<ReturnType<typeof makeUpdateAct>, 'apply' | 'cancel'>,
  state: Pick<ReturnType<typeof makeUpdateState>, 'status' | 'check'>,
): UpdateRoutes => ({
  updateStatus: () => state.status(),
  updateCheck: () => state.check(),
  updateApply: async () => {
    await act.apply();
    return state.status();
  },
  updateCancel: () => {
    act.cancel();
    return state.status();
  },
});

/**
 * Wires the update state and the act behind «Оновити»: the state checks the release repository at start, every 24 hours and on
 * `update.check`, reads the repository from the settings at each check (live), asks again when it changes, and publishes
 * `update.status` after each change, the act's too. The act installs the newer release: it waits for the studio's work to end,
 * fetches the installer into `<data>\updates`, checks its SHA-256, copies the database and the config, writes the update record and
 * hands the studio to the app window, which stops it and runs the installer. The running version is the layout's. A check loads
 * nothing and writes nothing.
 */
export const buildUpdate = ({
  settings,
  layout,
  config,
  database,
  bus,
  log,
  router,
  updating,
  engineBusy,
  timers = systemTimers,
  update,
  updated,
}: UpdateContext): WiredUpdate => {
  const state = makeUpdateState({
    feed: update?.feed ?? NO_FEED,
    running: layout.version,
    repo: () => updateRepoOf(settings.config()),
    clock: systemClock,
    timers,
    act: () => actOf(updating, act),
    changed: (status) => {
      try {
        bus.publish({ type: 'update.status', data: status });
      } catch (error) {
        // a bus that cannot take the event (the studio is closing) loses a notification only: the status is read again on demand
        log.warn({ err: error }, 'the update status could not be published');
      }
    },
  });
  const work = workOf(router, engineBusy, updating);
  updating.readWork(work);
  const act = makeUpdateAct({
    release: () => state.status().available,
    running: layout.version,
    feed: update?.feed ?? NO_FEED,
    repo: () => updateRepoOf(settings.config()),
    work,
    installers:
      update?.installers ??
      makeInstallerStore({
        folder: updatesFolderOf(config.dataDir),
        files: router.actDownloads.files,
      }),
    copies: update?.copies ?? copiesOf(database, config.dataDir),
    record: makeUpdateRecord(config.dataDir),
    timers,
    changed: () => {
      updating.follow(act.state());
      state.actMoved();
    },
    started: updated,
  });
  followRepository(settings, bus, state);
  if (updated !== undefined) {
    followEngineStep(act, bus, router.environment, (error) => {
      log.warn({ err: error }, 'the engine’s state could not be read for the update');
    });
  }
  if (update !== undefined) {
    state.start();
  }
  return {
    routes: routesOf(act, state),
    stop: async () => {
      await act.stop();
      await state.stop();
    },
  };
};
