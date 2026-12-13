import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  AllowedHostSchema,
  AppError,
  DeviceSchema,
  DEFAULT_ENGINE_PORT,
  DEFAULT_HTTPS_PORT,
  DEFAULT_LLM_TEMPERATURE,
  DEFAULT_LLM_TIMEOUT_MS,
  DEFAULT_MCP_PORT,
  DEFAULT_SERVER_PORT,
  EngineSettingsPatchSchema,
  FolderPathSchema,
  HistorySettingsPatchSchema,
  isLlmPort,
  isRecord,
  isReservedPort,
  KeysSettingsPatchSchema,
  NetworkPortSchema,
  LlmBaseUrlSchema,
  LlmModelOverridesSchema,
  LlmSamplingSchema,
  LlmServerFileSchema,
  LlmSourceSchema,
  LlmTemperatureSchema,
  MAINTENANCE_MESSAGE_MAX,
  HelpersSettingsPatchSchema,
  McpPortSchema,
  parseStored,
  ModelIdSchema,
  ModelParamsSchema,
  ModelVariantIdSchema,
  PreviewsSettingsPatchSchema,
  PromptsSettingsSchema,
  RemoteSettingsPatchSchema,
  SPEND_LIMIT_MAX,
  CloudFileSchema,
  SourceKeysFileSchema,
  StorageSettingsPatchSchema,
  UpdateFileSchema,
  WindowsAbsolutePathSchema,
} from '@onart/contracts';
import { writeAtomic } from '@onart/infra';
import { z } from 'zod';

import { readAtCurrentVersion, stampedWithVersion } from './config-version.ts';
import {
  IDLE_PAIR_MESSAGE,
  idlePairRefused,
  MemoryFileSchema,
  memorySettingsOf,
} from './settings-memory.ts';
import {
  inUseServerOf,
  LLM_SERVER_FILE_KEYS,
  serverFacts,
  serversMadeOf,
  serversOf,
  withoutKeys,
} from './settings-llm-servers.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { guardedDriveOf } from './system-drive.ts';

import type { RuntimeLayout } from './runtime-layout.ts';
import type { Logger } from 'pino';

/** True when the studio may bind `port` (outside 9223–9232, and outside the llama-server's range). */
export const isFreeToUse = (port: number): boolean => !isReservedPort(port) && !isLlmPort(port);

/**
 * The queue's boot keys: all still accepted, so no `config.json` fails at boot. `minFreeVramMb` is the floor of
 * a job's working VRAM need. `idleFreeMinutes` / `idleStopMinutes` are the defaults of `memory.idleToRamMinutes` /
 * `memory.idleOutMinutes` while those keys are absent: read, never rewritten (`settings-memory.ts`). Times are whole minutes.
 */
const QueueConfigSchema = z
  .strictObject({
    /** Free VRAM a job needs as its working floor: below it the job waits for room. */
    minFreeVramMb: z.int().min(0).default(4096),
    /** The default of `memory.idleToRamMinutes` while that key is absent (the first idle step, VRAM → RAM). */
    idleFreeMinutes: z.int().positive().default(10),
    /** The default of `memory.idleOutMinutes` while that key is absent (the second idle step, out of memory). */
    idleStopMinutes: z.int().positive().default(30),
  })
  .refine((queue) => queue.idleStopMinutes >= queue.idleFreeMinutes, {
    message: 'idleStopMinutes must not be smaller than idleFreeMinutes',
    path: ['idleStopMinutes'],
  });

/**
 * One model's overrides as a file may hold them. A studio before the memory placement decided where the helper runs stored a
 * `device` key per model: it is read and dropped, since the placement alone decides now.
 */
const StoredOverridesSchema = z.preprocess(
  (value) =>
    isRecord(value)
      ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'device'))
      : value,
  LlmModelOverridesSchema,
);

/** The `llm` section as the file may hold it: every key optional, `baseUrl` unfilled so the derivation can tell it was absent. */
const LlmFileSchema = z.strictObject({
  /** The address of the one server of a file from before the list: read as the first of `servers` (`settings-llm-servers.ts`). */
  baseUrl: LlmBaseUrlSchema.optional(),
  /** The model of the one server of a file from before the list. */
  model: z.string().min(1).optional(),
  /** The key of the one server of a file from before the list. */
  apiKey: z.string().min(1).optional(),
  /** The assistant's servers, in the order they were connected: each its address, its key (sent as `Authorization: Bearer`), its model and sampling. */
  servers: z.array(LlmServerFileSchema).optional(),
  /** The id of the server the assistant runs on: absent or gone, the first of the list. */
  active: z.string().min(1).optional(),
  /** The counter the servers' ids are made from: it only grows, so an id is never used twice. */
  serversMade: z.int().nonnegative().optional(),
  temperature: LlmTemperatureSchema.default(DEFAULT_LLM_TEMPERATURE),
  /** The values set for an external server besides the temperature; absent: none, the server's own defaults apply. */
  sampling: LlmSamplingSchema.optional(),
  /** The monthly limit of the assistant's calls on a priced external server; absent: none. */
  monthlyLimit: z.number().positive().max(SPEND_LIMIT_MAX).optional(),
  /** One call may take this long, in milliseconds. */
  timeoutMs: z.int().positive().default(DEFAULT_LLM_TIMEOUT_MS),
  /** Who answers the helper: absent is derived, see {@link deriveLlm}. */
  source: LlmSourceSchema.optional(),
  /** The extra start flags of the studio's llama-server, one line of words; absent: none. Judged by `settings.set` against the installed server's help. */
  flags: z.string().min(1).optional(),
  /**
   * The opt-in of a port-pinned studio to run its own llama-server, on this one port (never of the studio's range 9250–9254 or the reserved
   * 9223–9232: `NetworkPortSchema` refuses those). Only a smoke instance writes it, into its own file; the user's studio ignores it.
   */
  launch: z.strictObject({ port: NetworkPortSchema }).optional(),
  /**
   * The studio-run models: the active one (an installed id), each model's own values, only where they depart, and the quant each model
   * runs (a model → an installed id of it), only where it departs from the studio's own pick.
   */
  local: z
    .strictObject({
      active: z.string().min(1).optional(),
      models: z.record(z.string().min(1), StoredOverridesSchema).default({}),
      quants: z.record(z.string().min(1), z.string().min(1)).default({}),
    })
    .optional(),
});

/**
 * Reads the source of the helper from what the file says. Nothing is written at boot.
 *
 * - `source` present: as written.
 * - none, but a server (a `servers` entry, or the one server of a file from before the list: a `baseUrl`, `model` or `apiKey`,
 *   which only an external server takes): `external`, a server the config names.
 * - none and nothing naming a server (a fresh config): `studio` with no active model, which spawns nothing; the cell reads
 *   «немає» and its menu offers «Знайти LLM». A test or an agent's world that must never spawn a helper states its source.
 *
 * The assistant runs on the server in use (`active`, else the first of the list): its address, key, model and sampling are the section's
 * `baseUrl`, `apiKey`, `model` and `sampling`, the one place every caller of the assistant reads its server from.
 */
const deriveLlm = (file: z.output<typeof LlmFileSchema>) => {
  const { active, serversMade, local, source } = file;
  const servers = [...serversOf(file)];
  const inUse = inUseServerOf(servers, active);
  return {
    ...withoutKeys(file, [...LLM_SERVER_FILE_KEYS, 'local', 'source']),
    servers,
    ...(inUse === undefined ? {} : { active: inUse.id }),
    serversMade: serversMadeOf(servers, serversMade),
    ...serverFacts(inUse),
    source: source ?? (servers.length > 0 ? ('external' as const) : ('studio' as const)),
    local: {
      ...(local?.active === undefined ? {} : { active: local.active }),
      models: local?.models ?? {},
      quants: local?.quants ?? {},
    },
  };
};

/** The `llm` section of `config.json`: who answers the helper, the external server, and the studio-run models. */
const LlmConfigSchema = LlmFileSchema.transform(deriveLlm);

/** The `llm` section with its defaults applied. */
export type LlmConfig = z.infer<typeof LlmConfigSchema>;

/**
 * The `paths` section: folders the user chose. Every key is optional —
 * absent means the default, and the defaults live where they are used (the runtime layout, the
 * first writable model root). A bad folder is refused by `settings.set` (`paths-policy.ts`), which
 * is the only writer; a hand-edited file is only checked for being an absolute Windows path.
 */
const PathsConfigSchema = z.strictObject({
  /** The engine home (ComfyUI and its venv); live: the engine slot reads the install of the new folder. Unset: the app's own `engine` folder. */
  engine: FolderPathSchema.optional(),
  /** Where new model files go (first writable model root); live. Unset: the app's own `models` folder. */
  models: FolderPathSchema.optional(),
  /** The default output root for new projects; live. */
  gallery: FolderPathSchema.optional(),
});

/** The `paths` section as the config holds it. */
export type PathsConfig = z.infer<typeof PathsConfigSchema>;

/**
 * The `access` section: the stored password's hash and the switch that makes other devices give it. They are apart, so a
 * password is kept while the switch is off. A file from before the switch (a hash and no `passwordOn`) reads as on; a switch with
 * no hash to ask for reads as off.
 */
const AccessConfigSchema = z
  .strictObject({
    passwordHash: z.string().min(1).optional(),
    passwordOn: z.boolean().optional(),
  })
  .transform(({ passwordHash, passwordOn }) => ({
    ...(passwordHash === undefined ? {} : { passwordHash }),
    passwordOn: passwordHash !== undefined && (passwordOn ?? true),
  }));

/** `<data-dir>/config.json`. Every key is optional; defaults live here. */
export const ConfigFileSchema = z
  .strictObject({
    /** The shape of the file's keys (`config-version.ts`): the write path stamps it, the read brings an older file up to date. Absent: a file from before the key. */
    version: z.int().min(1).optional(),
    ports: z
      .strictObject({
        server: NetworkPortSchema.default(DEFAULT_SERVER_PORT),
        engine: NetworkPortSchema.default(DEFAULT_ENGINE_PORT),
        /** The https listener for other devices: open only while `network.lan` is on. */
        https: NetworkPortSchema.default(DEFAULT_HTTPS_PORT),
      })
      .prefault({}),
    /** Extra hosts, exact, e.g. the tailnet name Tailscale Serve forwards. */
    allowedHosts: z.array(AllowedHostSchema).default([]),
    /**
     * A retired key: models live only in the studio's own folder (`paths.models`), so extra folders are no longer read. An old file
     * that still names some loads as before and the value is ignored.
     */
    modelDirs: z.array(z.string()).optional(),
    /** The LoRA catalog. */
    loras: z
      .strictObject({
        /**
         * The folder «Відкрити теку» opens and a LoRA is dropped into; the `loras` of the models folder when absent. The
         * engine must see it too: it is listed in the engine's `extra_model_paths.yaml`, or it lies in a model root's `loras`
         * already.
         */
        dropFolder: WindowsAbsolutePathSchema.optional(),
      })
      .prefault({}),
    /** The queue's boot keys (and the idle defaults of `memory`). */
    queue: QueueConfigSchema.prefault({}),
    /**
     * The model memory's «Автоматично завантажувати» switches and idle minutes: the contracts' patch shape, the file keeps its keys and rules. Every key optional: an absent key reads as its default (switches off, the queue's idle
     * minutes). `settings.set` is the one writer; `settings-memory.ts` reads it.
     */
    memory: MemoryFileSchema.optional(),
    /**
     * The depth of the window's action history: the contracts' patch shape. Absent reads as
     * `HISTORY_DEPTH.default`; a depth equal to it is never stored. `settings.set` is the one writer; the SPA reads it live.
     */
    history: HistorySettingsPatchSchema.optional(),
    /** The one-letter keys' switch: the contracts' patch shape. Absent reads as on; `singleLetter: true` is never stored. `settings.set` is the one writer; the SPA reads it live. */
    keys: KeysSettingsPatchSchema.optional(),
    /**
     * What other devices may do (the five rights): the contracts' patch shape. Absent reads as the defaults (read and generate); a right equal
     * to its default is never stored. `settings.set` from this PC is the one writer; the remote guard reads it at every call.
     */
    remote: RemoteSettingsPatchSchema.optional(),
    /** The key or token of each source that takes one (Hugging Face, Civitai): the text, in plain text like the LLM's API key; absent means none stored. `settings.set` from the PC is the one writer; the Hugging Face client and the downloads read it live. */
    sourceKeys: SourceKeysFileSchema.optional(),
    /** The repository the app's releases are read from (absent is the product's own) and the read-only token for a private one, in plain text like the keys above. `settings.set` from the PC is the one writer; every check reads it live. */
    update: UpdateFileSchema.optional(),
    /** The key of each provider that runs models on its own servers (fal), in plain text like the LLM's API key, and the user's switch that lets agents spend; absent means no key and no switch. `settings.set` from the PC is the one writer; the provider's engine reads it at every call. */
    cloud: CloudFileSchema.optional(),
    /**
     * Sharp live previews: the contracts' patch shape. Absent reads as off; `sharp: false` is never stored.
     * `settings.set` is the one writer; the engine driver asks for the method at every generation.
     */
    previews: PreviewsSettingsPatchSchema.optional(),
    /**
     * When the studio empties the trashes by itself (`trashAfterDays`: 7, 30 or 90): the contracts' patch shape. Absent is «Ніколи»;
     * `null` is never stored. `settings.set` is the one writer; the daily check reads it live.
     */
    storage: StorageSettingsPatchSchema.optional(),
    /**
     * The helper models' picks (a file name under the kind's folder) and the degrid choice: the contracts' patch shape. Absent reads as
     * the defaults; departures only. `settings.set` is the one writer (an agent may not name it); every use reads it afresh.
     */
    helpers: HelpersSettingsPatchSchema.optional(),
    /**
     * The extra start flags of the engine and the first run's switch `local`: the contracts' patch shape. Absent reads as none and as on;
     * an empty list and `local: true` are never stored. `settings.set` is the one writer; the engine slot reads the flags at every start
     * and `environment.install` reads the switch at every call.
     */
    engine: EngineSettingsPatchSchema.optional(),
    /**
     * The prompt profiles and which workspace uses which: the contracts' shape, departures only (a text with no key runs with the text
     * the studio ships). `settings.set` is the one writer; every helper call reads it afresh.
     */
    prompts: PromptsSettingsSchema.optional(),
    /**
     * The OpenAI-compatible LLM server behind prompt correction: any server that
     * speaks `/v1/chat/completions` and `/v1/models`. `settings.set` edits it at run time.
     */
    llm: LlmConfigSchema.prefault({}),
    /** The engine, models and gallery folders. */
    paths: PathsConfigSchema.prefault({}),
    /**
     * Who may reach the studio. The port is `ports.server`. `lan` true: the studio listens on all IPv4
     * interfaces so the phone on the home Wi-Fi can open it; false (the default): on 127.0.0.1 only. Both live (`lan-control.ts`).
     */
    network: z.strictObject({ lan: z.boolean().default(false) }).prefault({}),
    /**
     * Where the movable parts of each model run: `textEncoder` maps a model id to `gpu` or `cpu`; no entry means
     * the GPU. `settings.set` edits it and keeps only the `cpu` entries; each job reads it, so a change applies to the next one.
     */
    devices: z
      .strictObject({ textEncoder: z.record(ModelIdSchema, DeviceSchema).default({}) })
      .prefault({}),
    /**
     * Which file each model loads: `variants` maps a model id to its roles and each role to a variant id of
     * the manifest. Only departures from the manifest's default are kept; each submit reads it, so a change applies to the next job.
     */
    models: z
      .strictObject({
        variants: z
          .record(ModelIdSchema, z.record(z.string().min(1), ModelVariantIdSchema))
          .default({}),
        /**
         * The user's departures from each model's recommended parameters: `cfg`, `sampler`, `scheduler` and each
         * profile's `steps` / `longSide`. Read live through the effective registry (`model-params.ts`); only departures are kept.
         */
        params: z.record(ModelIdSchema, ModelParamsSchema).default({}),
        /** The family the user chose for each model file of his own (local model id → entry id or `generic`); a stale choice reads as none. */
        families: z.record(ModelIdSchema, ModelIdSchema).default({}),
      })
      .prefault({}),
    /**
     * The agents' door: `mcp.enabled` is the one switch of the MCP server the studio supervises and of stdio
     * `onart mcp` sessions (off by default, so two instances never clash), `mcp.port` where the server listens on 127.0.0.1.
     * Both are live: `settings.set` applies them at once.
     */
    agent: z
      .strictObject({
        mcp: z
          .strictObject({
            enabled: z.boolean().default(false),
            port: McpPortSchema.default(DEFAULT_MCP_PORT),
          })
          .prefault({}),
        /** The user's «Обслуговування»: while `enabled`, agents' submits are refused with `message`. Live: the agent guard reads it at each call. */
        maintenance: z
          .strictObject({
            enabled: z.boolean().default(false),
            message: z.string().max(MAINTENANCE_MESSAGE_MAX).default(''),
          })
          .prefault({}),
      })
      .prefault({}),
    /**
     * The password for other devices: `passwordHash` is the salted scrypt hash `settings.set`
     * writes from `access.password`; absent means no password stored. `passwordOn` is the switch (`access.passwordOn`): devices
     * give the password only while it is on, and the hash is kept while it is off. Never the password itself, and never
     * returned to a client. Live: the gate reads both at each request.
     */
    access: AccessConfigSchema.prefault({}),
  })
  .refine((file) => file.ports.server !== file.ports.engine, {
    path: ['ports', 'server'],
    message: 'the studio and the engine cannot share a port; pick another for ports.server',
  })
  .refine(
    (file) => file.ports.https !== file.ports.server && file.ports.https !== file.ports.engine,
    {
      path: ['ports', 'https'],
      message:
        'https cannot share a port with the studio or the engine; pick another for ports.https',
    },
  )
  .refine((file) => !idlePairRefused(memorySettingsOf(file)), {
    path: ['memory', 'idleOutMinutes'],
    message: IDLE_PAIR_MESSAGE,
  });

/** The section of `config.json` that holds the device password: it reads no key it does not know. */
const PASSWORD_SECTION = 'access';

/**
 * `config.json` as this version reads it: keys a newer build wrote are read past, their paths in `ignored`, except in the password
 * section, which fails closed: a key there this version does not know (a password typed into the file by hand) refuses the file as
 * the strict schema does, so the section never reads as «no password» by leaving a key out.
 */
export const parseConfigFile = (input: unknown) => {
  const parsed = parseStored(ConfigFileSchema, input);
  return parsed.success && parsed.ignored.some((path) => path.startsWith(`${PASSWORD_SECTION}.`))
    ? { ...ConfigFileSchema.safeParse(input), ignored: [] }
    : parsed;
};

/** The studio's configuration: `config.json` with defaults, plus where the data lives. */
export type StudioConfig = Omit<z.infer<typeof ConfigFileSchema>, 'modelDirs'> & {
  /** The paths of the keys of `config.json` this version does not know (a newer build wrote them): read past, kept in the file, absent when none. */
  readonly ignoredKeys?: readonly string[];
  /** Absolute; holds config.json, studio.db and logs/. */
  readonly dataDir: string;
  /**
   * The app's own models folder: the first model root while `paths.models` is unset. It is
   * `<dataDir>/models` unless the process was started with another (`ConfigOverrides.modelsHome`): only
   * `loadProductionConfig` passes the layout's real one, so a test studio keeps its models, and writes its downloads
   * and dropped LoRAs, inside its own data dir. `undefined` leaves it out of the roots (the folder checks use that to
   * ask what the other model folders are).
   */
  readonly modelsHome: string | undefined;
  /**
   * The drive nothing of the studio is put on (`guardedDriveOf`): the system drive in the repo's layout, undefined for an
   * installed app, so a PC with one drive works.
   */
  readonly guardedDrive: string | undefined;
  /**
   * The port this process binds at start: the `--port` override (0 lets the OS pick one, tests), else
   * `ports.server`, which stays what the file says so the settings show the configured port. A later change of
   * `network.port` moves the listener live (`lan-control.ts`).
   */
  readonly listenPort: number;
  /**
   * Whether this process listens on all IPv4 interfaces: `network.lan`, except that an
   * explicit `--port` pins loopback. `--port` is how agents' and tests' studios are started (port
   * 0 or 93xx, their own data dir); none of them may open a Windows Firewall prompt on the user's
   * desktop. The user's studio is started without `--port` and follows `network.lan`.
   */
  readonly lanInForce: boolean;
  /** Whether the process was started with `--port`: its port and loopback were given at start, so `network.lan` and `network.port` never reach it (`networkInForce.pinned`). */
  readonly portPinned: boolean;
};

/** Says once what the read of `config.json` left out: the keys a newer build wrote. */
export const logConfigNotes = (config: StudioConfig, log: Logger | undefined): void => {
  if (config.ignoredKeys !== undefined) {
    log?.warn(
      { keys: config.ignoredKeys },
      'config.json holds keys this version does not know: they are ignored and kept in the file',
    );
  }
};

/** What the command line may override (`--data-dir`, `--port`; a port also pins loopback, see `StudioConfig.lanInForce`). */
export interface ConfigOverrides {
  dataDir?: string;
  /** 0 lets the OS pick a free port (tests). */
  port?: number;
  /** The app's own models folder (the layout's); absent means `<dataDir>/models`. Only the user's studio passes it. */
  modelsHome?: string;
}

/** Reads `config.json` as JSON, a file of an older version brought up to the current one (a missing file is `{}`, a BOM is skipped); `INVALID_INPUT` when unreadable. */
export const readConfigFile = async (file: string): Promise<unknown> => {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return {};
    }
    throw new AppError('INVALID_INPUT', `Cannot read ${file}: ${String(error)}`, { cause: error });
  }
  try {
    // Notepad saves UTF-8 with a BOM, which JSON.parse refuses.
    return readAtCurrentVersion(JSON.parse(text.replace(/^\uFEFF/, '')) as unknown);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new AppError('INVALID_INPUT', `${file} is not valid JSON: ${reason}`, {
      details: { file },
    });
  }
};

/** Writes `config.json` (`content` as JSON at the current version, replacing the file atomically): the one writer of the file, for `settings.set` and for a fresh install's first file. */
export const writeConfigFile = (file: string, content: unknown): Promise<void> =>
  writeAtomic(file, `${JSON.stringify(stampedWithVersion(content), null, 2)}\n`);

/**
 * Reads and validates `<data-dir>/config.json` (a missing file means all defaults). An
 * invalid file fails with an `INVALID_INPUT` whose message names the file and each bad
 * key in plain words, so the user can fix it without reading code. The data dir comes from
 * `--data-dir`, else from the layout: `<repo>/data` in dev; a packaged build has no default and
 * refuses.
 */
export const loadConfig = async (
  overrides: ConfigOverrides = {},
  layout: RuntimeLayout = runtimeLayout(),
): Promise<StudioConfig> => {
  const dataDir = layout.resolveDataDir(overrides.dataDir);
  const file = join(dataDir, 'config.json');
  const raw = await readConfigFile(file);
  const parsed = parseConfigFile(raw);
  if (!parsed.success) {
    throw new AppError('INVALID_INPUT', `${file} is invalid:\n${z.prettifyError(parsed.error)}`, {
      details: { file },
    });
  }
  return studioConfigOf(parsed, dataDir, overrides, layout);
};

/** The studio's configuration over the settings read (the file's, or the defaults, with the keys read past) and where the data lives. */
export const studioConfigOf = (
  { data, ignored }: { data: z.infer<typeof ConfigFileSchema>; ignored: readonly string[] },
  dataDir: string,
  overrides: ConfigOverrides,
  layout: RuntimeLayout,
): StudioConfig => ({
  ...data,
  ...(ignored.length === 0 ? {} : { ignoredKeys: ignored }),
  dataDir,
  modelsHome: overrides.modelsHome ?? join(dataDir, 'models'),
  guardedDrive: guardedDriveOf(layout),
  listenPort: overrides.port ?? data.ports.server,
  lanInForce: data.network.lan && overrides.port === undefined,
  portPinned: overrides.port !== undefined,
});
