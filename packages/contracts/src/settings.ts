import { z } from 'zod';

import { DeviceSchema } from './adapter.ts';
import { AppSettingsPatchShape, AppSettingsShape } from './app-settings.ts';
import {
  DEFAULT_MCP_PORT,
  DEV_SERVER_PORT,
  isAgentInstancePort,
  isLlmPort,
  isReservedPort,
  LLM_PORT_MESSAGE,
  MCP_PORT_MESSAGE,
  RESERVED_PORTS,
} from './constants.ts';
import { AccessSettingsPatchSchema, AccessSettingsSchema } from './device-password.ts';
import { BytesSchema } from './download.ts';
import { EngineSettingsPatchSchema, EngineSettingsSchema } from './engine-settings.ts';
import {
  HelpersSettingsPatchSchema,
  HelpersSettingsSchema,
  PreviewsSettingsPatchSchema,
  PreviewsSettingsSchema,
} from './helper-hub.ts';
import { FingerprintSchema, HttpsProblemSchema } from './https.ts';
import { TimestampSchema } from './ids.ts';
import { ModelIdSchema } from './manifest.ts';
import { MemorySettingsPatchSchema, MemorySettingsSchema } from './memory-settings.ts';
import { ModelsSettingsPatchSchema, ModelsSettingsSchema } from './models-settings.ts';
import { pathPairFromWindows, WindowsAbsolutePathSchema } from './paths.ts';
import {
  CloudSettingsPatchSchema,
  CloudSettingsSchema,
  REMOTE_SERVICE_IDS,
  SPEND_LIMIT_MAX,
} from './remote-provider.ts';
import { RemoteSettingsPatchSchema, RemoteSettingsSchema } from './remote-rights.ts';
import { PromptsSettingsPatchSchema, PromptsSettingsSchema } from './prompt-settings.ts';
import { StorageSettingsPatchSchema, StorageSettingsSchema } from './storage.ts';

// The «Промти» and the helper models' shapes live in their own files; `index.ts` exports this one whole.
export * from './prompt-settings.ts';
export * from './helper-hub.ts';
export * from './llm-knobs.ts';

/** The address a server's OpenAI-compatible API lives at, up to and including `/v1`. */
export const DEFAULT_LLM_BASE_URL = 'http://127.0.0.1:8080/v1';
/** The temperature of the prompt-correction call when the user sets none. */
export const DEFAULT_LLM_TEMPERATURE = 0.4;
/** How long one LLM call may take before it is given up, in milliseconds. */
export const DEFAULT_LLM_TIMEOUT_MS = 60_000;

/**
 * The base URL of an OpenAI-compatible server (llama-server, Ollama, LM Studio): `http(s)`,
 * no query or fragment; trailing slashes are dropped so `${baseUrl}/models` is always well formed.
 */
export const LlmBaseUrlSchema = z
  .string()
  .trim()
  .refine(
    (text) => {
      try {
        const url = new URL(text);
        return (url.protocol === 'http:' || url.protocol === 'https:') && !url.search && !url.hash;
      } catch {
        return false;
      }
    },
    { message: 'expected an http(s) address without a query, e.g. "http://127.0.0.1:8080/v1"' },
  )
  .transform((text) => text.replace(/\/+$/, ''));

/** The sampling temperature of the LLM calls. */
export const LlmTemperatureSchema = z.number().min(0).max(2);

/** The smallest context the studio starts its own llama-server with, in tokens: the first step of the ladder. */
export const LLM_CONTEXT_FLOOR = 4096;
/** The most the studio offers for a model whose header does not say its own context length: the range that has run. */
export const LLM_CONTEXT_UNKNOWN_CEILING = 32_768;
/**
 * The largest step the ladder ever reaches, and the most a stored context may be: llama-server parses `--ctx-size` as a signed
 * 32-bit integer, so a longer one could never start.
 */
export const LLM_CONTEXT_CEILING = 2 ** 31 - 1;

/**
 * The context sizes to offer a model, ascending: 4k doubling up to the model's own context length
 * (`modelMax`, from its GGUF header), and that length itself when it is no step of the ladder (40960 ends the ladder at
 * 32k, 40k). Without a length the ladder stops at {@link LLM_CONTEXT_UNKNOWN_CEILING}. Never empty: a model shorter than the
 * floor still gets the floor. The memory fit judges each step afterwards (`offeredContexts` in core).
 */
export function llmContextSteps(modelMax?: number): number[] {
  const top = Math.min(
    modelMax !== undefined && modelMax > 0 ? modelMax : LLM_CONTEXT_UNKNOWN_CEILING,
    LLM_CONTEXT_CEILING,
  );
  const steps = [LLM_CONTEXT_FLOOR];
  for (let next = LLM_CONTEXT_FLOOR * 2; next <= top; next *= 2) {
    steps.push(next);
  }
  if (top > (steps.at(-1) ?? 0)) {
    steps.push(Math.floor(top));
  }
  return steps;
}
/** One context size of the studio's own llama-server: a whole number of tokens from the floor up; the model's own length bounds what is offered. */
export const LlmContextSchema = z.number().int().min(LLM_CONTEXT_FLOOR).max(LLM_CONTEXT_CEILING);
/** One context size of the studio's own llama-server. */
export type LlmContext = z.infer<typeof LlmContextSchema>;

/**
 * Range and step of each sampling slider of a studio-run model (the steps are the pre-mortem's, so a
 * slider never invents one). `topK` is a whole number.
 */
export const LLM_SAMPLING_RANGES = {
  temperature: { min: 0, max: 2, step: 0.05 },
  topP: { min: 0, max: 1, step: 0.01 },
  topK: { min: 0, max: 200, step: 1 },
  minP: { min: 0, max: 1, step: 0.01 },
  presencePenalty: { min: -2, max: 2, step: 0.1 },
} as const;

/**
 * What llama.cpp itself uses for a sampling value (a «—» cell of a family profile means this
 * value, and it is sent only when the user overrides it. `temperature` has no entry: every profile names one.
 */
export const LLM_SAMPLING_DEFAULTS = {
  topP: 0.95,
  topK: 40,
  minP: 0.05,
  presencePenalty: 0,
} as const;

/** The most layers a stored «Частково» may name: far past any model's block count (the runtime never goes beyond the model's own count). */
export const LLM_LAYERS_CEILING = 1024;

/**
 * What the user set for one studio-run model, only where it departs from the family profile: the context, and
 * the sampling sent with each request (a slider applies to the next call with no restart; only `context` restarts the
 * server). Where it runs is the memory placement's alone (`ram` is the processor), never a setting of the model, except
 * that «Частково» is a place with a number: `gpuLayers`, how many of the model's layers sit on the card (`-ngl`), set
 * only while the helper's place is «Частково». `projector` is the file name of the vision projector the model runs with
 * (the user's pick; absent = the studio's own pairing). Both restart the server.
 */
export const LlmModelOverridesSchema = z.strictObject({
  context: LlmContextSchema.optional(),
  gpuLayers: z.int().min(0).max(LLM_LAYERS_CEILING).optional(),
  projector: z.string().min(1).optional(),
  temperature: z
    .number()
    .min(LLM_SAMPLING_RANGES.temperature.min)
    .max(LLM_SAMPLING_RANGES.temperature.max)
    .optional(),
  topP: z.number().min(LLM_SAMPLING_RANGES.topP.min).max(LLM_SAMPLING_RANGES.topP.max).optional(),
  topK: z.int().min(LLM_SAMPLING_RANGES.topK.min).max(LLM_SAMPLING_RANGES.topK.max).optional(),
  minP: z.number().min(LLM_SAMPLING_RANGES.minP.min).max(LLM_SAMPLING_RANGES.minP.max).optional(),
  presencePenalty: z
    .number()
    .min(LLM_SAMPLING_RANGES.presencePenalty.min)
    .max(LLM_SAMPLING_RANGES.presencePenalty.max)
    .optional(),
});
/** What the user set for one studio-run model. */
export type LlmModelOverrides = z.infer<typeof LlmModelOverridesSchema>;

/**
 * A change of one model's own values: the keys named change, the rest stay. `gpuLayers` and `projector` take `null` to forget
 * the pick («Авто»), as they have no recommended value an equal write could drop.
 */
export const LlmModelOverridesPatchSchema = z.strictObject({
  ...LlmModelOverridesSchema.partial().shape,
  gpuLayers: LlmModelOverridesSchema.shape.gpuLayers.nullable(),
  projector: LlmModelOverridesSchema.shape.projector.nullable(),
});
/** A change of one model's own values. */
export type LlmModelOverridesPatch = z.input<typeof LlmModelOverridesPatchSchema>;

/**
 * The sampling values the user set for the external server besides the temperature: only those moved off the server's own default
 * are stored, and a request carries a value only when it is set and the server reported its knob.
 */
export const LlmSamplingSchema = LlmModelOverridesSchema.pick({
  topP: true,
  topK: true,
  minP: true,
  presencePenalty: true,
});
/** The sampling values set for the external server. */
export type LlmSampling = z.infer<typeof LlmSamplingSchema>;

/** Who answers the helper: a llama-server the studio runs, or the server at `baseUrl`. */
export const LlmSourceSchema = z.enum(['studio', 'external']);
/** Who answers the helper. */
export type LlmSource = z.infer<typeof LlmSourceSchema>;

/**
 * The studio-run models as settings show them: the `active` one (an installed id; absent = none picked) and each
 * model's overrides, keyed by id.
 */
export const LlmLocalSettingsSchema = z.strictObject({
  active: z.string().optional(),
  models: z.record(z.string().min(1), LlmModelOverridesSchema),
});
/** The studio-run models as settings show them. */
export type LlmLocalSettings = z.infer<typeof LlmLocalSettingsSchema>;

/**
 * The LLM server as settings show it. The API key is never returned: `apiKeySet` says only
 * whether one is stored. `source` and `local` are optional so a studio that does not know them yet
 * still parses: absent reads as `external` with nothing picked; the server fills both once it runs the model itself.
 */
export const LlmSettingsSchema = z.strictObject({
  baseUrl: z.string(),
  /** The model id sent in each request; absent until the user picks one. */
  model: z.string().optional(),
  apiKeySet: z.boolean(),
  temperature: z.number(),
  /** The values set for the external server besides the temperature (absent: none). */
  sampling: LlmSamplingSchema.optional(),
  /** The monthly limit of the assistant's calls on a priced external server, in the spend currency (absent: none). */
  monthlyLimit: z.number().positive().optional(),
  /** This calendar month's spend of those calls, in the spend currency (absent while there is none and no limit). */
  spent: z.number().nonnegative().optional(),
  source: LlmSourceSchema.optional(),
  local: LlmLocalSettingsSchema.optional(),
  /**
   * The extra start flags of the studio's llama-server, one line of words (a flag and the values after it); empty when none. The server
   * always fills it; optional so a client written before it still parses.
   */
  flags: z.string().optional(),
  /**
   * What the stored flags do now: `pending` when the running helper was started with other flags (a call holds it, so it was not
   * restarted yet), `dropped` the stored words the installed llama-server would stop on, left out of its start.
   */
  flagsFacts: z.strictObject({ pending: z.boolean(), dropped: z.array(z.string()) }).optional(),
});
/** The LLM server as settings show it. */
export type LlmSettings = z.infer<typeof LlmSettingsSchema>;

/**
 * A `Host` header value the studio answers besides 127.0.0.1 and localhost: exact, lowercase,
 * with an optional `:port` (Tailscale Serve sends the tailnet name without one).
 */
export const AllowedHostSchema = z
  .string()
  .regex(
    /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/,
    'expected a lowercase host name with an optional :port, e.g. "pc.tailnet.ts.net"',
  );

/** Why a port in 9223–9232 is refused, in one human line. */
export const RESERVED_PORT_MESSAGE = `ports ${String(RESERVED_PORTS.from)}–${String(RESERVED_PORTS.to)} belong to the Figma plugins; pick another`;

/**
 * A port the studio may use: the one it listens on and the engine's: a whole number the OS lets a program bind,
 * outside the Figma plugin range 9223–9232 and the llama-server's 9250–9254.
 */
export const NetworkPortSchema = z
  .int()
  .min(1)
  .max(65_535)
  .refine((port) => !isReservedPort(port), {
    message: RESERVED_PORT_MESSAGE,
  })
  .refine((port) => !isLlmPort(port), {
    message: LLM_PORT_MESSAGE,
  });

/**
 * The network section as settings show it: the extra hosts the studio answers,
 * whether it listens on the home network (`lan`) and its port. Both act at once: the listener opens, closes or moves
 * as soon as the setting is stored (`networkInForce` says what it listens on now).
 */
export const NetworkSettingsSchema = z.strictObject({
  allowedHosts: z.array(AllowedHostSchema),
  /** True: all IPv4 interfaces (the phone can connect); false: this PC only (127.0.0.1). Off until the user turns it on. */
  lan: z.boolean(),
  /** The studio's port. */
  port: NetworkPortSchema,
});
/** The network section as settings show it. */
export type NetworkSettings = z.infer<typeof NetworkSettingsSchema>;

/**
 * A change of the network section; a missing key stays as it is. `allowedHosts` is the whole new
 * list of extra hosts (it replaces the old one), each trimmed and lowercased first; a repeated
 * host is kept once. Loopback is always allowed and is not listed. `lan` and `port` act at once; a `port` another program
 * holds is refused (`CONFLICT`, `details { key: 'network.port', reason: 'busy' }`) and nothing is stored.
 */
export const NetworkSettingsPatchSchema = z.strictObject({
  allowedHosts: z
    .array(z.string().trim().toLowerCase().pipe(AllowedHostSchema))
    .transform((hosts) => [...new Set(hosts)])
    .optional(),
  lan: z.boolean().optional(),
  port: NetworkPortSchema.optional(),
});
/** A change of the network section (input side: before the hosts are normalised). */
export type NetworkSettingsPatch = z.input<typeof NetworkSettingsPatchSchema>;

/**
 * Why the studio closed its network listener by itself: it found itself on a network it had not been used on, or one it could
 * not read, with access on and no password. Kept until the user turns access on again.
 */
export const NetworkNoticeSchema = z.object({
  reason: z.literal('unknown-network'),
  /** The network's name as Windows calls it (the profile's name); absent when the network could not be read. */
  network: z.string().optional(),
  /** When the studio closed the listener. */
  at: TimestampSchema,
});
/** Why the studio closed its network listener by itself. */
export type NetworkNotice = z.infer<typeof NetworkNoticeSchema>;

/**
 * How the studio listens right now, which the settings alone cannot tell: `lan` is whether the network
 * listener is open and `port` the port it holds; both follow the settings at once, a process started with `--port` apart.
 */
export const NetworkInForceSchema = z.strictObject({
  /** True: listening on all IPv4 interfaces; false: on 127.0.0.1 only. */
  lan: z.boolean(),
  /** The port it listens on. */
  port: z.int().min(0).max(65_535),
  /**
   * The addresses other devices open: this PC's own IPv4 addresses on its networks, the private ones first, also while `lan`
   * is off or the https door could not open (they do not answer then). `https://<ip>:<https port>`: other devices come by https
   * only. Empty when the PC has no network.
   */
  phoneUrls: z.array(z.string()),
  /**
   * The name the studio announces on the home network (`onart-2.local` when another device holds `onart.local`),
   * to type where `phoneUrls` are typed: the same scheme and port as they. Absent while `lan` is off or no name is held (the
   * announcement is still being probed, or UDP 5353 could not be used).
   */
  nameUrl: z.string().optional(),
  /** Why the https door is not open though access is on (so `lan` is false and no other device is served). Absent otherwise. */
  httpsProblem: HttpsProblemSchema.optional(),
  /** The SHA-256 fingerprint of the root other devices install (public), once the studio made it. */
  rootFingerprint: FingerprintSchema.optional(),
  /**
   * True when the process was started with `--port`: the port is the one it was told and loopback is
   * pinned, so a change of `lan` or `port` in the settings never reaches this process (it would wait
   * for a restart that does not read it). The «Мережа» section says «Задано під час запуску» then.
   */
  pinned: z.boolean(),
  /** Set while the studio's last word on access was to close it on an unknown network; absent otherwise. */
  notice: NetworkNoticeSchema.optional(),
});
/** How the studio listens right now. */
export type NetworkInForce = z.infer<typeof NetworkInForceSchema>;

/**
 * A folder the user typed: trimmed and written in its canonical form (`e:/Models//` is
 * `E:\Models`; see `pathPairFromWindows`), a Windows absolute path. Whether it is a good place is
 * the server's call (the `paths` policy), not the schema's. The tag `format: "path"` sits on the input side (the string
 * before the pipe), which is the side `onart api` reads to translate a typed path from any form.
 */
export const FolderPathSchema = z
  .string()
  .trim()
  .meta({ format: 'path' })
  .pipe(WindowsAbsolutePathSchema)
  .transform((text) => pathPairFromWindows(text).win);

/**
 * The `paths` section as settings show it: the folders the user chose, as configured; a missing
 * key means the default. A changed `engine` is in force at once: the studio reads the install of the new folder.
 */
export const PathsSettingsSchema = z.strictObject({
  /** ComfyUI's home (its venv); unset = the runtime layout's default. A folder set here that is no home (an engines root) is resolved to the home inside it. */
  engine: z.string().optional(),
  /** The studio's one models folder: new model files go there and no model is read elsewhere; unset = the app's own models folder. */
  models: z.string().optional(),
  /** The default output root for new projects; unset = the SPA's own choice. */
  gallery: z.string().optional(),
});
/** The `paths` section as settings show it. */
export type PathsSettings = z.infer<typeof PathsSettingsSchema>;

/**
 * One `paths` key in a change: a folder sets it, an empty string forgets it (back to the default). A union so that the input's
 * JSON Schema shows both branches: only the folder one is a path (`onart api` leaves the reset value alone).
 */
const PathPatchSchema = z.union([z.string().trim().pipe(z.literal('')), FolderPathSchema]);

/** A partial change of the `paths` section: a missing key stays as it is. */
export const PathsSettingsPatchSchema = z.strictObject({
  engine: PathPatchSchema.optional(),
  models: PathPatchSchema.optional(),
  gallery: PathPatchSchema.optional(),
});
/** A partial change of the `paths` section (input side: before the folders are tidied). */
export type PathsSettingsPatch = z.input<typeof PathsSettingsPatchSchema>;

/**
 * The folders the studio uses right now, which the settings alone cannot tell: an unset key
 * means a default only the server knows.
 */
export const PathsInForceSchema = z.strictObject({
  /** The engines' root in use (the parent of ComfyUI's home `paths.engine` when its name is ours), else ComfyUI's home itself; `paths.engine` always names the home. */
  engine: z.string(),
  /** The folder new model files go to: `paths.models`, else the first writable model root; absent when there is none. */
  models: z.string().optional(),
  /** The gallery: `paths.gallery`, else the studio's own `projects` folder. */
  gallery: z.string(),
});
/** The folders the studio uses right now. */
export type PathsInForce = z.infer<typeof PathsInForceSchema>;

/** One folder at rest: where it is, what lies in it, and the free room on its drive. */
export const FolderFactSchema = z.object({
  /** The folder in force (`pathsInForce`). */
  path: z.string(),
  /**
   * Bytes of the files under it, from the last weighing: a background scan, kept until the folder changes, never run for the
   * call that asks. `null` until the first weighing ends and when the folder cannot be read; a weighing that follows a
   * change shows the previous figure meanwhile.
   */
  bytes: BytesSchema.nullable(),
  /** Free bytes on the drive that holds it, read at the call; `null` when the drive does not answer. */
  free: BytesSchema.nullable(),
});
/** One folder at rest. */
export type FolderFact = z.infer<typeof FolderFactSchema>;

/** The data folder at rest: where it is and the free room on its drive (the root row of the first run); never weighed. */
export const DataFolderFactSchema = FolderFactSchema.omit({ bytes: true });
/** The data folder at rest. */
export type DataFolderFact = z.infer<typeof DataFolderFactSchema>;

/** The folders of the «Теки» section at rest (`settings.folders`), and the data folder; `models` is absent when no model root is writable. */
export const FoldersStatusSchema = z.object({
  data: DataFolderFactSchema,
  gallery: FolderFactSchema,
  models: FolderFactSchema.optional(),
  engine: FolderFactSchema,
});
/** The folders at rest. */
export type FoldersStatus = z.infer<typeof FoldersStatusSchema>;

/**
 * Where the movable parts of each model run, as configured: `textEncoder` maps a model id to `gpu` or
 * `cpu`; a model with no entry runs on the GPU, the engine's default. Only the text encoder moves per job
 * (ComfyUI's `CLIPLoader` `device`); the VAE and the diffusion model need an engine restart, and the LLM needs the studio to run
 * llama-server, so they have no key yet. The setting is read when a job is built and is no part of the picture's identity. The encoder's
 * place chip in the memory settings reads and writes it beside the part's place (`cpu` is the chip's «Процесор»).
 */
export const DevicesSettingsSchema = z.strictObject({
  textEncoder: z.record(ModelIdSchema, DeviceSchema),
});
/** Where the movable parts of each model run. */
export type DevicesSettings = z.infer<typeof DevicesSettingsSchema>;

/**
 * A change of the `devices` section: `textEncoder` carries the models to change and is merged per model, so a call
 * for one model keeps the others; `gpu` removes that model's entry (back to the default). `cpu` is refused for a
 * model that is unknown or whose manifest has no text encoder variant with `cpu` (`canRunOnCpu`; `INVALID_INPUT`,
 * `details.key`).
 */
export const DevicesSettingsPatchSchema = z.strictObject({
  textEncoder: z.record(ModelIdSchema, DeviceSchema).optional(),
});
/** A change of the `devices` section. */
export type DevicesSettingsPatch = z.input<typeof DevicesSettingsPatchSchema>;

/**
 * The port of the MCP server the studio supervises: a {@link NetworkPortSchema} port that is neither the
 * Vite dev server's 9242 nor one of the agents' app instances' 9260–9289. The studio's own and the engine's port are the
 * server's call (it knows them): `settings.set` refuses them as `INVALID_INPUT` with `details { key: 'agent.mcp.port', reason }`.
 */
export const McpPortSchema = NetworkPortSchema.refine(
  (port) => port !== DEV_SERVER_PORT && !isAgentInstancePort(port),
  { message: MCP_PORT_MESSAGE },
);

/** The most characters of the user's message to agents on maintenance. */
export const MAINTENANCE_MESSAGE_MAX = 200;

/**
 * «Обслуговування»: while `enabled`, `generate.submit` and `postprocess.run` from an agent are refused with
 * `MAINTENANCE` and the `message` (the user's words, empty allowed). Live; an agent may set it, as any setting.
 */
export const MaintenanceSettingsSchema = z.strictObject({
  enabled: z.boolean(),
  message: z.string().max(MAINTENANCE_MESSAGE_MAX),
});
/** «Обслуговування» as settings show it. */
export type MaintenanceSettings = z.infer<typeof MaintenanceSettingsSchema>;

/**
 * The «Агент» section as settings show it: `mcp.enabled` is the one switch of both doors an agent comes in by
 * (the HTTP listener the studio supervises and stdio `onart mcp` sessions); `mcp.port` is where the listener binds, on
 * 127.0.0.1 only. Off by default; both are live.
 */
export const AgentSettingsSchema = z.strictObject({
  mcp: z.strictObject({ enabled: z.boolean(), port: McpPortSchema }),
  /** The user's «Обслуговування». Optional so a client written before it still parses; the server always fills it. */
  maintenance: MaintenanceSettingsSchema.optional(),
});
/** The «Агент» section as settings show it. */
export type AgentSettings = z.infer<typeof AgentSettingsSchema>;

/** A change of the «Агент» section; a missing key stays as it is. */
export const AgentSettingsPatchSchema = z.strictObject({
  mcp: z
    .strictObject({ enabled: z.boolean().optional(), port: McpPortSchema.optional() })
    .optional(),
  maintenance: z
    .strictObject({
      enabled: z.boolean().optional(),
      message: z.string().max(MAINTENANCE_MESSAGE_MAX).optional(),
    })
    .optional(),
});
/** A change of the «Агент» section. */
export type AgentSettingsPatch = z.input<typeof AgentSettingsPatchSchema>;

/** What the «Агент» section shows before the user touches it: the switch off, the default port. */
export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  mcp: { enabled: false, port: DEFAULT_MCP_PORT },
  maintenance: { enabled: false, message: '' },
};

/**
 * What `settings.changed` and `settings.set` carry: the LLM server, the network, the folders, where model parts run, which
 * model files load and the agents' MCP switch. `agent` is optional so a client written before the agent section still parses; the
 * server always fills it in.
 */
export const SettingsSchema = z.strictObject({
  llm: LlmSettingsSchema,
  network: NetworkSettingsSchema,
  paths: PathsSettingsSchema,
  devices: DevicesSettingsSchema,
  models: ModelsSettingsSchema,
  agent: AgentSettingsSchema.optional(),
  /** The password for other devices: optional so a client written before it still parses; the server always fills it. */
  access: AccessSettingsSchema.optional(),
  /** The model memory's switches and idle times: optional so a client written before it still parses; the server always fills it. */
  memory: MemorySettingsSchema.optional(),
  /** The depth of the window's action history and the one-letter keys' switch: the server always fills them. */
  ...AppSettingsShape,
  /** Sharp live previews: optional so a client written before it still parses; the server always fills it. */
  previews: PreviewsSettingsSchema.optional(),
  /** The helper models' picks and the degrid choice: optional so a client written before it still parses; the server always fills it. */
  helpers: HelpersSettingsSchema.optional(),
  /** The engine's extra start flags: optional so a client written before it still parses; the server always fills it. */
  engine: EngineSettingsSchema.optional(),
  /** The texts of the assistant that the user changed: optional so a client written before it still parses; the server always fills it. */
  prompts: PromptsSettingsSchema.optional(),
  /** What other devices may do (the five rights): optional so a client written before it still parses; the server always fills it. */
  remote: RemoteSettingsSchema.optional(),
  /** When the studio empties the trashes by itself: optional so a client written before it still parses; the server always fills it. */
  storage: StorageSettingsSchema.optional(),
  /** Which providers have a key stored and whether agents may spend (never a key's text): optional so a client written before it still parses; the server always fills it. */
  cloud: CloudSettingsSchema.optional(),
});
/** What `settings.get` returns. */
export type Settings = z.infer<typeof SettingsSchema>;

/**
 * The answer of `settings.get`: the settings and, beside them, the folders and the network in force
 * (`settings.changed` carries the settings alone).
 */
export const SettingsGetResultSchema = SettingsSchema.extend({
  pathsInForce: PathsInForceSchema,
  networkInForce: NetworkInForceSchema,
});
/** The answer of `settings.get`. */
export type SettingsGetResult = z.infer<typeof SettingsGetResultSchema>;

/** A partial change of the studio-run models; see {@link LlmSettingsPatchSchema}. */
export const LlmLocalPatchSchema = z.strictObject({
  active: z.string().trim().optional(),
  models: z.record(z.string().min(1), LlmModelOverridesPatchSchema.nullable()).optional(),
});
/** A partial change of the studio-run models. */
export type LlmLocalPatch = z.input<typeof LlmLocalPatchSchema>;

/**
 * A partial change of the LLM section: a missing key stays as it is. An empty `model` or
 * `apiKey` forgets the stored value.
 */
export const LlmSettingsPatchSchema = z.strictObject({
  baseUrl: LlmBaseUrlSchema.optional(),
  model: z.string().trim().optional(),
  apiKey: z.string().trim().optional(),
  /**
   * Puts back the key the last change of `apiKey` replaced or forgot (the server keeps it in memory
   * only, until it restarts): the «Скасувати» of a key change. `INVALID_INPUT` when there is none;
   * cannot be combined with `apiKey`.
   */
  restoreApiKey: z.literal(true).optional(),
  temperature: LlmTemperatureSchema.optional(),
  /** The values for the external server besides the temperature, all at once: a key left out is forgotten, so the server's own default applies. */
  sampling: LlmSamplingSchema.optional(),
  /** The monthly limit of the assistant's calls on a priced external server; `null` takes it away. */
  monthlyLimit: z.number().positive().max(SPEND_LIMIT_MAX).nullable().optional(),
  /** Who answers the helper: switching runs or stops the studio's own llama-server. */
  source: LlmSourceSchema.optional(),
  /**
   * The studio-run models: `active` must be an installed id (`''` forgets it); `models` is merged per model and key —
   * a model set to `null`, or a key set to the profile's value, is removed, so only departures are stored.
   */
  local: LlmLocalPatchSchema.optional(),
  /**
   * The extra start flags of the studio's llama-server as one line (`--flash-attn on -t 8`), checked by the installed llama-server's own
   * `--help` before they are kept: a name it does not list, a value it does not take or one of the studio's own words is
   * `INVALID_INPUT` with `details` of {@link EngineFlagRefusalDetailsSchema} (`key` `llm.flags`). An empty line forgets them. Only this PC.
   */
  flags: z.string().trim().optional(),
});
/** A partial change of the LLM section (input side: before the base URL is normalised). */
export type LlmSettingsPatch = z.input<typeof LlmSettingsPatchSchema>;

/** Input of `settings.set`: only the given sections change. */
export const SettingsSetInputSchema = z.strictObject({
  llm: LlmSettingsPatchSchema.optional(),
  network: NetworkSettingsPatchSchema.optional(),
  paths: PathsSettingsPatchSchema.optional(),
  devices: DevicesSettingsPatchSchema.optional(),
  models: ModelsSettingsPatchSchema.optional(),
  agent: AgentSettingsPatchSchema.optional(),
  access: AccessSettingsPatchSchema.optional(),
  memory: MemorySettingsPatchSchema.optional(),
  ...AppSettingsPatchShape,
  previews: PreviewsSettingsPatchSchema.optional(),
  helpers: HelpersSettingsPatchSchema.optional(),
  engine: EngineSettingsPatchSchema.optional(),
  prompts: PromptsSettingsPatchSchema.optional(),
  remote: RemoteSettingsPatchSchema.optional(),
  storage: StorageSettingsPatchSchema.optional(),
  cloud: CloudSettingsPatchSchema.optional(),
});
/** Input of `settings.set` (the side a client writes). */
export type SettingsSetInput = z.input<typeof SettingsSetInputSchema>;

/** Every key `settings.set` may change, dotted (`section.key`). */
export const SETTING_KEYS = [
  'llm.baseUrl',
  'llm.model',
  'llm.apiKey',
  'llm.temperature',
  'llm.sampling',
  'llm.monthlyLimit',
  'llm.source',
  'llm.local.active',
  'llm.local.models',
  'llm.flags',
  'network.allowedHosts',
  'network.lan',
  'network.port',
  'paths.engine',
  'paths.models',
  'paths.gallery',
  'devices.textEncoder',
  'models.variants',
  'models.params',
  'models.families',
  'agent.mcp.enabled',
  'agent.mcp.port',
  'agent.maintenance.enabled',
  'agent.maintenance.message',
  'access.password',
  'access.passwordOn',
  'memory.autoLoad.diffusion',
  'memory.autoLoad.llm',
  'memory.autoLoad.aux',
  'memory.groupWhere.diffusion',
  'memory.groupWhere.llm',
  'memory.groupWhere.aux',
  'memory.places',
  'memory.idleToRamMinutes',
  'memory.idleOutMinutes',
  'memory.ramCapMb',
  'memory.vramCapMb',
  'history.depth',
  'keys.singleLetter',
  ...PreviewsSettingsSchema.keyof().options.map((key) => `previews.${key}` as const),
  ...HelpersSettingsSchema.keyof().options.map((key) => `helpers.${key}` as const),
  'engine.flags',
  'engine.local',
  'prompts.profiles',
  'prompts.assign',
  'remote.rights',
  'storage.trashAfterDays',
  'sourceKeys.huggingface',
  'sourceKeys.civitai',
  'update.repo',
  ...REMOTE_SERVICE_IDS.flatMap((id) => [`cloud.keys.${id}`] as const),
  'cloud.connect',
  'cloud.connectionModels',
  'cloud.connectionKey',
  'cloud.disconnect',
  'cloud.active',
  'cloud.agentsMaySpend',
  'cloud.limit',
] as const;
/** A key `settings.set` may change. */
export type SettingKey = (typeof SETTING_KEYS)[number];

/**
 * Output of `settings.set`: the settings now stored, as `settings.get` shows them. Every key is in force when the call
 * answers: nothing waits for a restart (`previews.sharp` included: the engine driver asks for the preview method at every
 * generation). `settings.changed` carries the same settings.
 */
export const SettingsSetResultSchema = SettingsSchema;
/** Output of `settings.set`. */
export type SettingsSetResult = z.infer<typeof SettingsSetResultSchema>;
