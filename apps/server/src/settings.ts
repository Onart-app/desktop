import { join } from 'node:path';

import { AppError } from '@onart/contracts';

import { logConfigNotes, writeConfigFile } from './config.ts';
import { engineFolderShownOf, engineHomeOf } from './engine-home.ts';
import { buildInspectLlm } from './llm.ts';
import { downloadRoot } from './model-roots.ts';
import { nameUrlOf, phoneUrls, systemInterfaces, trackAddresses } from './network-addresses.ts';
import { checkPaths } from './paths-policy.ts';
import { given, prepareChange } from './settings-change.ts';
import { keysNamed } from './settings-keys.ts';
import { engineSettingsOf } from './settings-engine.ts';
import { historySettingsOf } from './settings-history.ts';
import { keysSettingsOf } from './settings-hotkeys.ts';
import { remoteSettingsOf } from './settings-remote.ts';
import { storageSettingsOf } from './settings-storage.ts';
import { updateSettingsOf } from './settings-update.ts';
import { cloudSettingsOf } from './settings-cloud.ts';
import { refuseUncheckedKeys, sourceKeysSettingsOf } from './settings-source-keys.ts';
import type { SourceKeyCheck, SourceKeyCheckRef } from './settings-source-keys.ts';
import { helpersSettingsOf } from './settings-helpers.ts';
import { previewsSettingsOf } from './settings-previews.ts';
import { liveSections } from './settings-live.ts';
import { llmFlagFactsOf, llmSettingsOf, testedLlm } from './settings-llm.ts';
import {
  announceAfterFlags,
  flagsActed,
  notifyRuntimes,
  replaceStoredSections,
} from './settings-replace.ts';
import { memorySettingsOf } from './settings-memory.ts';
import { makeMoves } from './settings-moves.ts';
import { defaultGalleryFolder } from './trash.ts';

import type { LlmConfig, StudioConfig } from './config.ts';
import type { HttpsFace, InterfaceReader } from './network-addresses.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { McpHooksRef } from './settings-agent.ts';
import type { ChangeContext, ConfigPatch, PartTypesRef, PathsJudge } from './settings-change.ts';
import type { EngineFlagFacts } from './settings-engine.ts';
import type { LlmHooksRef } from './settings-llm.ts';
import type { ManifestOf } from './settings-models.ts';
import type { ReplaceContext } from './settings-replace.ts';
import type { EngineHooks, NetworkHooks } from './settings-moves.ts';
import type { EventBus, LlmInspection } from '@onart/core';
import type { Logger } from 'pino';
import type {
  LlmTask,
  LlmTestResult,
  NetworkInForce,
  NetworkNotice,
  PathsInForce,
  Settings,
} from '@onart/contracts';

/** What `makeSettingsStore` is built from. */
interface SettingsDeps extends Pick<SettingsOptions, 'partTypes'> {
  /** Holds `config.json`. */
  dataDir: string;
  /** The config as `loadConfig` read it: what is in force until the first change. */
  initial: StudioConfig;
  /** Announces the new settings (`settings.changed`). */
  publish: (settings: Settings) => void;
  /** Asks the server of the given live LLM section for its model ids, the knobs it reports for the chosen model and whether it prices its calls. */
  inspect: (llm: () => LlmConfig, signal?: AbortSignal) => Promise<LlmInspection>;
  /** Judges the folders a change names against the config in force (see {@link PathsJudge}). */
  checkPaths: PathsJudge;
  /** The engine home a config puts the studio on: `paths.engine`, else the layout's (`pathsInForce.engine`). */
  engineHome: (config: StudioConfig) => string;
  /** The folder the «Рушій» row names for a config: the engines' root, else the home (`pathsInForce.engine`). */
  engineFolder: (config: StudioConfig) => string;
  /** The gallery folder when `paths.gallery` is unset: the studio's own `projects` folder. */
  defaultGallery: string;
  /** The port the listener holds now (a `--port 0` studio is told the real one; a move of it is followed), what `networkInForce` and the phone's URLs name. */
  listeningPort: () => number;
  /** Reads this PC's interfaces: the real ones unless a test brings its own. */
  interfaces: InterfaceReader;
  /** The mDNS name the studio holds now (`onart.local`), or null: `networkInForce.nameUrl`. */
  lanName: () => string | null;
  /** Whether the network listener is open now: `networkInForce.lan`. */
  lan: () => boolean;
  /** Where the https door stands: the port the addresses name, why it is not open, the root's fingerprint; the addresses stay http when absent. */
  https?: (() => HttpsFace) | undefined;
  /** Why the studio closed access by itself (`networkInForce.notice`). */
  notice: () => NetworkNotice | undefined;
  /** Whether the model exists and some text encoder variant of its manifest has `cpu` (`canRunOnCpu`): the only models `devices.textEncoder` may put on `cpu`. */
  canRunTextEncoderOnCpu: (model: string) => boolean;
  /** This calendar month's spend on the cloud models, read at each `settings.get`: the cloud section shows it and what is left of the limit. */
  spent?: (() => number) | undefined;
  /** This calendar month's spend of the assistant's calls on a priced server, read at each `settings.get` (`llm.spent`). */
  assistantSpent?: (() => number) | undefined;
  /** The registry's manifest of a model: `models.variants` is judged against it. */
  manifestOf: ManifestOf;
  /** The LLM runtime's side of `llm.source` / `llm.local`. */
  llmHooks: LlmHooksRef;
  /** The MCP runtime's side of `agent.mcp.*`. */
  mcpHooks: McpHooksRef;
  /** Where a listener that could not go back to its port after a failed write is logged; nowhere when absent. */
  log?: Logger | undefined;
  /** The check a source's new key passes before it is stored, once `bindKeyCheck` binds it. */
  keyCheck: SourceKeyCheckRef;
}

/** The live settings: what the server reads at each use, and what the settings API edits. */
export interface SettingsStore {
  /** The LLM section now in force, key included: for the server's own calls, never for a client. */
  llm: () => LlmConfig;
  /** The extra `Host` values the studio answers now; the HTTP guard reads it at each request. */
  allowedHosts: () => readonly string[];
  /**
   * This PC's own IPv4 addresses as last enumerated — at start, at each `settings.set` and each
   * `settings.get` (`networkInForce`) — which the Host check accepts with the port.
   */
  ownAddresses: () => readonly string[];
  /** Enumerates the PC's addresses again and returns them (the Host check does it before it refuses a Host). */
  refreshAddresses: () => readonly string[];
  /**
   * How the studio listens now (`settings.get`'s `networkInForce`): `lan` is whether the network listener is open
   * `port` the port it holds (both follow the settings at once). Enumerates the PC's addresses again.
   */
  networkInForce: () => NetworkInForce;
  /**
   * The whole config now in force: the one `loadConfig` read, with the sections `settings.set`
   * edits (`llm`, `allowedHosts`, `network`, `ports`, `paths`, `devices`, `models`) as last written. Read it at each use, never keep it.
   * `paths.engine` is the configured folder; the engine slot reads the install of it as soon as it changes.
   */
  config: () => StudioConfig;
  /** The settings as a client may see them (no secrets). */
  get: () => Settings;
  /**
   * Announces the settings now in force again (`settings.changed`) with nothing changed: for a fact of `networkInForce` that
   * moves by itself (the mDNS name claimed ~1 s after start, or lost to a clash), so the SPA refetches `settings.get`.
   */
  announce: () => void;
  /**
   * The folders in use right now (`settings.get`'s `pathsInForce`): the engines' root the
   * studio runs from (ComfyUI's home when that is not in one), the folder new model files go to (absent when no model root is writable)
   * and the gallery.
   */
  pathsInForce: () => PathsInForce;
  /**
   * Applies a partial change: the whole file is validated, the folders judged, `config.json`
   * replaced atomically, and every key is in force before it returns: the listener moves to a new port, the engine slot reads
   * the install of a new engine folder. `author` (the user's SPA or an agent) is whoever a model load that
   * the change queues stands in the queue for.
   * @throws AppError `INVALID_INPUT` when the result would not be a valid config, a folder is refused, or `llm.local.active`
   * names a model that is not installed (`details.key` `llm.local.active`, `reason` `not-installed`); `CONFLICT` when a port is
   * held by another program (`details.key` `network.port`, `reason` `busy`) or a job runs while the engine's folder changes
   * (`details.key` `paths.engine`, `reason` `busy`)
   */
  set: (input: ConfigPatch, author?: LlmTask['author']) => Promise<Settings>;
  /**
   * Replaces whole sections of `config.json` with the values given, as they are stored (`undefined` removes one): a settings
   * import. In the same queue as `set`, the whole file validated and replaced atomically, the sections not named kept; the helper
   * and the engine follow a changed `llm` or `engine` as after `set`. It refuses a section of this PC (a folder, port, network, password).
   * @throws AppError `INVALID_INPUT` for such a section or when the result would not be a valid config; nothing is written then
   */
  replaceSections: (
    sections: Readonly<Record<string, unknown>>,
    author?: LlmTask['author'],
  ) => Promise<Settings>;
  /**
   * Writes `paths.engine` for the engine update's switch: judged and stored as `set` does, but neither refused for a busy slot nor
   * followed by the slot's swap, because the update holds the slot suspended and reloads it itself right after.
   */
  moveEngineQuietly: (folder: string) => Promise<void>;
  /** Binds the listener's side of `network.port` and of turning access on (`lan-control.ts`); a process started with `--port` binds none. */
  bindNetwork: (hooks: NetworkHooks) => void;
  /** Binds the engine slot's side of `paths.engine` (`model-services.ts`). */
  bindEngine: (hooks: EngineHooks) => void;
  /** Binds the check a source's new key passes before it is stored (`model-services.ts`, over the Hugging Face client's fetch). */
  bindKeyCheck: (check: SourceKeyCheck) => void;
  /** Calls the configured server's `/models`; failures answer `ok: false`, they do not throw. */
  testLlm: (signal?: AbortSignal) => Promise<LlmTestResult>;
}

const toSettings = (
  config: StudioConfig,
  engineFlags: EngineFlagFacts,
  llmFlags: EngineFlagFacts,
  spent: { cloud: number; assistant: number },
): Settings => {
  const { llm, allowedHosts, network, ports, paths, devices, models, agent, access } = config;
  return {
    llm: llmSettingsOf(llm, llmFlags, spent.assistant),
    network: { allowedHosts: [...allowedHosts], lan: network.lan, port: ports.server },
    paths: { ...paths },
    devices: { textEncoder: { ...devices.textEncoder } },
    models: {
      variants: Object.fromEntries(
        Object.entries(models.variants).map(([model, roles]) => [model, { ...roles }]),
      ),
      params: structuredClone(models.params),
      families: { ...models.families },
    },
    agent: { mcp: { ...agent.mcp }, maintenance: { ...agent.maintenance } },
    // whether a password is stored and whether devices must give it; the hash itself never leaves the server
    access: { passwordSet: access.passwordHash !== undefined, passwordOn: access.passwordOn },
    memory: memorySettingsOf(config),
    history: historySettingsOf(config),
    keys: keysSettingsOf(config),
    previews: previewsSettingsOf(config),
    helpers: helpersSettingsOf(config),
    engine: engineSettingsOf(config, engineFlags),
    prompts: { ...config.prompts },
    remote: remoteSettingsOf(config),
    storage: storageSettingsOf(config),
    sourceKeys: sourceKeysSettingsOf(config),
    update: updateSettingsOf(config),
    cloud: cloudSettingsOf(config, spent.cloud),
  };
};

/** This calendar month's spend on the cloud models now: none while no reader is bound. */
const spentOf = ({
  spent,
  assistantSpent,
}: Pick<SettingsDeps, 'spent' | 'assistantSpent'>): { cloud: number; assistant: number } => ({
  cloud: spent?.() ?? 0,
  assistant: assistantSpent?.() ?? 0,
});

/**
 * `restoreApiKey` becomes the plain `apiKey` write it stands for: the key the last change took away (`previousKey`, in memory only).
 * @throws AppError `INVALID_INPUT` when there is none, or the call also gives an `apiKey`
 */
const resolveRestore = (patch: ConfigPatch, previousKey: string | undefined): ConfigPatch => {
  if (patch.llm?.restoreApiKey !== true) {
    return patch;
  }
  if (patch.llm.apiKey !== undefined || previousKey === undefined) {
    throw new AppError('INVALID_INPUT', 'There is no earlier API key to restore.');
  }
  return { ...patch, llm: { ...patch.llm, restoreApiKey: undefined, apiKey: previousKey } };
};

/** The key `restoreApiKey` would put back after `patch`: the one it replaced, else the one kept so far. */
const keyAfter = (patch: ConfigPatch, taken: string | undefined, kept: string | undefined) =>
  patch.llm?.apiKey === undefined ? kept : taken;

/** The folders in use right now (`settings.get`'s `pathsInForce`): see {@link SettingsStore.pathsInForce}. */
const pathsInForceOf = (
  config: StudioConfig,
  engineFolder: string,
  defaultGallery: string,
): PathsInForce => {
  const models = downloadRoot(config)?.path;
  return {
    engine: engineFolder,
    ...(models === undefined ? {} : { models }),
    gallery: config.paths.gallery ?? defaultGallery,
  };
};

/** How the studio listens now: see {@link SettingsStore.networkInForce}. `addresses` are this PC's, enumerated just now. */
const networkInForceOf = (
  deps: Pick<SettingsDeps, 'initial' | 'listeningPort' | 'lan' | 'lanName' | 'notice' | 'https'>,
  addresses: readonly string[],
): NetworkInForce => {
  const https = deps.https?.() ?? {};
  const port = deps.listeningPort();
  return {
    lan: deps.lan(),
    port,
    phoneUrls: phoneUrls(addresses, port, https.port),
    pinned: deps.initial.portPinned,
    ...nameUrlOf(deps.lanName(), port, deps.lan(), https.port),
    ...given(https.problem, (one) => ({ httpsProblem: one })),
    ...given(https.root, (one) => ({ rootFingerprint: one })),
    ...given(deps.notice(), (one) => ({ notice: one })),
  };
};

/** What a change is judged against: the store's deps, the file, the config in force and the engine's flag facts. */
const changeContextOf = (
  deps: SettingsDeps,
  file: string,
  current: StudioConfig,
  moves: Pick<ReturnType<typeof makeMoves>, 'flagFacts' | 'engineHomesHeld'>,
): ChangeContext => ({
  file,
  current,
  judgePaths: deps.checkPaths,
  listeningPort: deps.listeningPort,
  canRunTextEncoderOnCpu: deps.canRunTextEncoderOnCpu,
  manifestOf: deps.manifestOf,
  llmHooks: deps.llmHooks,
  partTypes: deps.partTypes,
  engineFlagNames: moves.flagFacts().known,
  engineHome: deps.engineHome,
  engineHomesHeld: moves.engineHomesHeld(),
});

/**
 * The settings a change answers, once access it turned on is open. The network becomes known once the queue is free: the watch's own
 * check may be closing access through `set` meanwhile.
 */
const afterAccessOn = async (
  run: Promise<{ settings: Settings; accessTurnedOn: boolean }>,
  accessOn: () => Promise<void>,
): Promise<Settings> => {
  const { settings, accessTurnedOn } = await run;
  if (accessTurnedOn) {
    await accessOn();
  }
  return settings;
};

/** Binds the check a source's new key passes into `ref`, which each change reads. */
const bindKeyCheckOf =
  (ref: SourceKeyCheckRef) =>
  (check: SourceKeyCheck): void => {
    ref.current = check;
  };

/** A queue of writes: each runs after the one before it, so two at once lose nothing, and a refused one leaves the queue going. */
const makeWriteQueue = () => {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work);
    queue = run.catch(() => undefined);
    return run;
  };
};

/** What the store keeps between writes: the config in force, and the key the last change of `llm.apiKey` took away. */
interface StoreState {
  current: StudioConfig;
  /** In memory only: what «restoreApiKey» puts back. */
  previousKey?: string | undefined;
}

/** What one change is applied through: the store's deps, its file and state, and what announces the result. */
interface Writing {
  readonly deps: SettingsDeps;
  readonly file: string;
  readonly state: StoreState;
  readonly moves: ReturnType<typeof makeMoves>;
  readonly addresses: ReturnType<typeof trackAddresses>;
  readonly now: () => Settings;
  readonly republish: () => void;
}

/** Applies one change in its turn of the queue: see {@link SettingsStore.set}; `quiet` neither refuses a busy engine nor swaps it. */
const applyChange = async (
  { deps, file, state, moves, addresses, now, republish }: Writing,
  patch: ConfigPatch,
  author: LlmTask['author'],
  quiet: boolean,
): Promise<{ settings: Settings; accessTurnedOn: boolean }> => {
  const { llmHooks, mcpHooks } = deps;
  const { changed, parsed } = await prepareChange(
    changeContextOf(deps, file, state.current, moves),
    patch,
  );
  // the sections `settings.set` edits, and the memory section, on top of the config in force
  const next: StudioConfig = { ...state.current, ...liveSections(parsed), memory: parsed.memory };
  const engineMoved = quiet ? false : moves.refuseBusy(state.current, next);
  const movedFrom = await moves.movePort(patch, next);
  try {
    await writeConfigFile(file, changed);
  } catch (error) {
    await moves.undoPort(movedFrom);
    throw error;
  }
  state.previousKey = keyAfter(patch, state.current.llm.apiKey, state.previousKey);
  const accessTurnedOn = patch.network?.lan === true && !state.current.network.lan;
  state.current = next;
  addresses.refresh();
  // the engine takes the flags at its stop in the lane, after the work it waits behind: no answer and no write waits for that,
  // and the settings are published again once the engine has run its act, `pending` telling whether it took them
  void announceAfterFlags(flagsActed(moves, patch, llmHooks), republish, deps.log);
  const settings = now();
  deps.publish(settings);
  notifyRuntimes(patch, author, { llm: llmHooks, mcp: mcpHooks });
  if (movedFrom !== undefined) {
    mcpHooks.current?.studioMoved(); // the child reads the studio's address at its start only
  }
  if (engineMoved) {
    await moves.engineChanged();
  }
  return { settings, accessTurnedOn };
};

/**
 * The settings behind `settings.get` / `set` / `testLlm`. `config.json` stays
 * the one source and `set` the one way to write it: each call waits for the one before
 * (so two at once lose nothing), re-reads the file, puts the change on top, validates the whole
 * result with the config's own schema, judges the folders it names, and replaces the file
 * atomically. Keys the call does not name are kept as they were in the file (`ports`,
 * `llm.timeoutMs`...). The new values are in force before `set` returns — the next request already
 * meets the new host list, the next download the new models folder, the listener the new port, the engine slot the new engine folder.
 * `network.lan` is followed at once by the network listener (`lan-control.ts`). A refused change touches nothing. The API key is
 * stored in `config.json` in plain text (a local studio) and is never returned to a client.
 */
const makeSettingsStore = (deps: SettingsDeps): SettingsStore => {
  const { initial, publish, engineHome, llmHooks, mcpHooks } = deps;
  const file = join(deps.dataDir, 'config.json');
  const state: StoreState = { current: initial };
  const enqueue = makeWriteQueue();
  const addresses = trackAddresses(deps.interfaces); // this PC's, enumerated at start and after each change or read
  const moves = makeMoves(engineHome, deps.log);
  const flagFacts = moves.flagFacts();
  const llmFlagFacts = llmFlagFactsOf(llmHooks);
  const now = (): Settings => toSettings(state.current, flagFacts, llmFlagFacts, spentOf(deps));
  const republish = (): void => {
    publish(now());
  };
  const writing = { deps, file, state, moves, addresses, now, republish };
  const apply = (patch: ConfigPatch, author: LlmTask['author'], quiet = false) =>
    applyChange(writing, patch, author, quiet);
  const replacing: ReplaceContext = { ...writing, llmHooks, mcpHooks, log: deps.log };

  return {
    replaceSections: (sections, author = 'user') =>
      enqueue(async () => {
        await replaceStoredSections(replacing, sections, author);
        return now();
      }),
    llm: () => state.current.llm,
    allowedHosts: () => state.current.allowedHosts,
    ownAddresses: addresses.current,
    refreshAddresses: addresses.refresh,
    networkInForce: () => networkInForceOf(deps, addresses.refresh()),
    config: () => state.current,
    get: now,
    announce: republish,
    pathsInForce: () =>
      pathsInForceOf(state.current, deps.engineFolder(state.current), deps.defaultGallery),
    moveEngineQuietly: async (folder) => {
      await enqueue(() => apply({ paths: { engine: folder } }, 'user', true));
    },
    set: (input, author = 'user') => {
      if (keysNamed(input).length === 0 && input.llm?.restoreApiKey !== true) {
        return Promise.resolve(now());
      }
      // a new key is asked of its source before the change takes its place in the queue: no other write waits on that call
      const run = refuseUncheckedKeys(input.sourceKeys, deps.keyCheck.current).then(() =>
        enqueue(() => apply(resolveRestore(input, state.previousKey), author)),
      );
      return afterAccessOn(run, moves.accessOn);
    },
    bindNetwork: moves.bindNetwork,
    bindEngine: moves.bindEngine,
    bindKeyCheck: bindKeyCheckOf(deps.keyCheck),
    testLlm: (signal) => testedLlm(() => deps.inspect(() => state.current.llm, signal)),
  };
};

/** The listener facts `buildSettings` takes besides the config. */
export interface NetworkOptions {
  /** The port the listener holds now (a move of it is followed); the config's `listenPort` when absent (0 for a test's studio: the OS picks one). */
  listeningPort?: (() => number) | undefined;
  /** Reads this PC's network interfaces; the real ones unless a test brings its own. */
  interfaces?: InterfaceReader | undefined;
  /** The mDNS name the studio holds now, or null; none when absent. */
  lanName?: (() => string | null) | undefined;
  /** Whether the network listener is open now; what the config says at start when absent. */
  lan?: (() => boolean) | undefined;
  /** Why the studio closed access by itself, until the user turns it on again; none when absent. */
  notice?: (() => NetworkNotice | undefined) | undefined;
  /** Where the https door stands; the addresses stay http when absent. */
  https?: (() => HttpsFace) | undefined;
}

/** What `buildSettings` needs besides the config and the bus. */
export interface SettingsOptions extends NetworkOptions {
  /** Where the engine home and the folders the studio keeps come from. */
  layout: RuntimeLayout;
  /**
   * Whether a model exists and some text encoder variant of its manifest has `cpu`: `devices.textEncoder`
   * may put only such models on `cpu`. Nothing may when absent.
   */
  canRunTextEncoderOnCpu?: ((model: string) => boolean) | undefined;
  /** This calendar month's spend on the cloud models, read at each `settings.get` (`cloud.spent`); nothing is spent when absent. */
  spent?: (() => number) | undefined;
  /** This calendar month's spend of the assistant's calls on a priced server, read at each `settings.get` (`llm.spent`). */
  assistantSpent?: (() => number) | undefined;
  /** The registry's manifest of a model: `models.variants` is judged against it. Every model is unknown when absent. */
  manifestOf?: ManifestOf | undefined;
  /** The LLM runtime's side of `llm.source` / `llm.local`, bound by `wire` once the runtime exists. */
  llmHooks?: LlmHooksRef | undefined;
  partTypes?: PartTypesRef | undefined;
  /** The MCP runtime's side of `agent.mcp.*`, bound by `wire` once the runtime exists. */
  mcpHooks?: McpHooksRef | undefined;
  /** The studio's log: a failed rollback of the listeners' port is written to it. */
  log?: Logger | undefined;
}

/**
 * The live settings over `config.json`: a change is announced as `settings.changed`.
 * The folders are judged against the config in force and the engine home it puts the studio on (`paths.engine` is live).
 */
export const buildSettings = (
  config: StudioConfig,
  bus: EventBus,
  {
    layout,
    listeningPort = () => config.listenPort,
    notice = () => undefined,
    interfaces = systemInterfaces,
    lanName = () => null,
    lan = () => config.lanInForce,
    https,
    canRunTextEncoderOnCpu = () => false,
    spent,
    assistantSpent,
    manifestOf = () => undefined,
    llmHooks = {},
    partTypes,
    mcpHooks = {},
    log,
  }: SettingsOptions,
): SettingsStore => {
  logConfigNotes(config, log);
  return makeSettingsStore({
    keyCheck: {},
    dataDir: config.dataDir,
    initial: config,
    publish: (data) => {
      bus.publish({ type: 'settings.changed', data });
    },
    inspect: (llm, signal) => buildInspectLlm(llm)(signal),
    checkPaths: (candidate, keys, now) =>
      checkPaths({
        config: now,
        layout,
        candidate,
        keys,
        engineHome: engineHomeOf(now, layout),
      }),
    engineHome: (now) => engineHomeOf(now, layout),
    engineFolder: (now) => engineFolderShownOf(now, layout),
    defaultGallery: defaultGalleryFolder(config.dataDir),
    listeningPort,
    interfaces,
    lanName,
    lan,
    https,
    notice,
    canRunTextEncoderOnCpu,
    spent,
    assistantSpent,
    manifestOf,
    llmHooks,
    partTypes,
    mcpHooks,
    log,
  });
};
