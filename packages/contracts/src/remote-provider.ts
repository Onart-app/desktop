import { z } from 'zod';

import { ProviderPriceSchema, SizeListSchema } from './remote-price.ts';
import { SOURCE_KEY_MAX, SourceKeysPatchSchema } from './source-keys.ts';

// What the providers charge and what a month has spent belong to the same cloud section: one public door for both.
export * from './remote-price.ts';
// What a provider's own catalog gives of a model, as the studio keeps it: the adapters of the models read from the provider's API are made of it.
export * from './remote-catalog.ts';

/**
 * The servers that run a model for the studio (not `provider.ts`, which names the host of a catalog row). A model of one is
 * a remote model: a manifest with a `remote` block, no files on this PC, no engine process. The key of each is stored in the `cloud`
 * section, write-only.
 */
export const REMOTE_SERVICE_IDS = [
  'fal',
  'openrouter',
  'openai',
  'together',
  'recraft',
  'bfl',
  'gemini',
  'ideogram',
  'runware',
  'replicate',
  'higgsfield',
] as const;
/** The general protocols: a connection of one is made by an address and a key of the person's own, and is stored under `cloud.connections`. */
export const REMOTE_PROTOCOL_IDS = ['openai-compatible'] as const;
/** Every connection type, the services first and the protocols after them: the order of the settings' type menu. */
export const REMOTE_PROVIDER_IDS = [...REMOTE_SERVICE_IDS, ...REMOTE_PROTOCOL_IDS] as const;
/** A connection type the studio runs: the id of a row of {@link REMOTE_PROVIDER_FACTS}. */
export const RemoteProviderIdSchema = z.enum(REMOTE_PROVIDER_IDS);
/** A connection type the studio runs. */
export type RemoteProviderId = z.infer<typeof RemoteProviderIdSchema>;
/** A named service: its key is stored at its own id. */
export const RemoteServiceIdSchema = z.enum(REMOTE_SERVICE_IDS);
/** A named service. */
export type RemoteServiceId = z.infer<typeof RemoteServiceIdSchema>;
/** A general protocol, whose connections are stored in `cloud.connections`. */
export const RemoteProtocolIdSchema = z.enum(REMOTE_PROTOCOL_IDS);
/** A general protocol. */
export type RemoteProtocolId = z.infer<typeof RemoteProtocolIdSchema>;

/**
 * The id of a connection or of a type as a record keeps it: lowercase words joined by `-`. A manifest, a frame's sidecar and an error name
 * their server by this shape, not by {@link RemoteProviderIdSchema}: a record is history, and stays readable when a type is dropped later.
 */
export const RemoteConnectionIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);

/** Whether `id` is a type the studio runs. */
export const isRemoteProviderId = (id: string): id is RemoteProviderId =>
  (REMOTE_PROVIDER_IDS as readonly string[]).includes(id);

/** Whether `id` is a named service (its key is stored at its id), not a protocol's connection. */
export const isRemoteServiceId = (id: string): id is RemoteServiceId =>
  (REMOTE_SERVICE_IDS as readonly string[]).includes(id);

/** The id of the `n`-th connection of a protocol (`openai-compatible-1`): ids are made from a counter that only grows, so an id is never used twice. */
export const connectionIdOf = (type: RemoteProtocolId, n: number): string => `${type}-${String(n)}`;

/**
 * The connection type behind a provider id, as a model's row and a frame's sidecar record it beside the id: a protocol's connection
 * (`openai-compatible-1`) is of its protocol's type, a service's id is its own type's. It reads from the id alone, so it holds for a
 * connection that is gone.
 */
export const connectionTypeOf = (id: string): string =>
  REMOTE_PROTOCOL_IDS.find((type) => id.startsWith(`${type}-`)) ?? id;

/**
 * The code each connection type speaks to its server with: its client, its engine and what its models are made of. Several services may
 * share one wire (the OpenAI images shape is spoken by OpenAI, Together and Recraft).
 */
export const REMOTE_WIRES = [
  'fal',
  'openrouter',
  'openai-images',
  'bfl',
  'gemini',
  'ideogram',
  'runware',
  'replicate',
  'higgsfield',
] as const;
/** The code a connection type speaks to its server with. */
export type RemoteWire = (typeof REMOTE_WIRES)[number];

/**
 * What a connection type is: a `service` (one named provider with its own key page, fal.ai) or a `protocol` (a general interface any
 * service may speak, with an address of the person's own). The settings' type menu lists the services first, then the protocols.
 */
export const REMOTE_PROVIDER_GROUPS = ['service', 'protocol'] as const;
/** What a connection type is. */
export type RemoteProviderGroup = (typeof REMOTE_PROVIDER_GROUPS)[number];

/** What the studio knows of a provider that is a fact, not a word: its group, its wire and the two addresses a person is sent to. */
export interface RemoteProviderFacts {
  /** Whether the type is a named service or a general protocol; within a group the order of {@link REMOTE_PROVIDER_IDS} holds. */
  readonly group: RemoteProviderGroup;
  /** The code that speaks to the type's server. */
  readonly wire: RemoteWire;
  /** The service's own name, a brand that reads the same in every language (an error's text names the provider by it). */
  readonly name: string;
  /** The API's address a service on a shared wire is called at (`https`, no trailing slash); absent where the wire's client knows it. */
  readonly address?: string;
  /** The provider's own page where its API keys are made (`https`); the settings link to a key opens it outside the studio. Absent for a protocol, which has no provider of its own. */
  readonly keyPage?: string;
  /** The provider's home page (`https`); absent for a protocol. */
  readonly home?: string;
  /**
   * Whether the service names the price of each call before the call is sent (an estimate request): its rows hold no list price, and the
   * monthly limit is judged by that quote.
   */
  readonly quotesEachCall?: true;
}

/**
 * The facts of each provider by id, one table: every surface that sends a person to a provider reads its address here. The provider's
 * name and the sentences about it are words (`common.remoteProviders`, `web.widgets.cSettingsCloud`), not stored here.
 */
export const REMOTE_PROVIDER_FACTS: Readonly<Record<RemoteProviderId, RemoteProviderFacts>> = {
  fal: {
    group: 'service',
    wire: 'fal',
    name: 'fal',
    keyPage: 'https://fal.ai/dashboard/keys',
    home: 'https://fal.ai',
  },
  openrouter: {
    group: 'service',
    wire: 'openrouter',
    name: 'OpenRouter',
    keyPage: 'https://openrouter.ai/keys',
    home: 'https://openrouter.ai',
  },
  openai: {
    group: 'service',
    wire: 'openai-images',
    name: 'OpenAI',
    address: 'https://api.openai.com/v1',
    keyPage: 'https://platform.openai.com/api-keys',
    home: 'https://openai.com/api',
  },
  together: {
    group: 'service',
    wire: 'openai-images',
    name: 'Together AI',
    address: 'https://api.together.ai/v1',
    keyPage: 'https://api.together.ai/settings/projects/~current/api-keys',
    home: 'https://www.together.ai',
  },
  recraft: {
    group: 'service',
    wire: 'openai-images',
    name: 'Recraft',
    address: 'https://external.api.recraft.ai/v1',
    keyPage: 'https://www.recraft.ai/app/api/api-keys',
    home: 'https://www.recraft.ai',
  },
  bfl: {
    group: 'service',
    wire: 'bfl',
    name: 'Black Forest Labs',
    address: 'https://api.bfl.ai',
    keyPage: 'https://dashboard.bfl.ai',
    home: 'https://bfl.ai',
  },
  gemini: {
    group: 'service',
    wire: 'gemini',
    name: 'Google Gemini',
    address: 'https://generativelanguage.googleapis.com',
    keyPage: 'https://aistudio.google.com/apikey',
    home: 'https://aistudio.google.com',
  },
  ideogram: {
    group: 'service',
    wire: 'ideogram',
    name: 'Ideogram',
    address: 'https://api.ideogram.ai',
    keyPage: 'https://ideogram.ai/manage-api',
    home: 'https://ideogram.ai',
  },
  runware: {
    group: 'service',
    wire: 'runware',
    name: 'Runware',
    address: 'https://api.runware.ai',
    keyPage: 'https://runware.ai/signup',
    home: 'https://runware.ai',
  },
  replicate: {
    group: 'service',
    wire: 'replicate',
    name: 'Replicate',
    address: 'https://api.replicate.com',
    keyPage: 'https://replicate.com/account/api-tokens',
    home: 'https://replicate.com',
  },
  higgsfield: {
    group: 'service',
    wire: 'higgsfield',
    name: 'Higgsfield',
    address: 'https://api.higgsfield.ai',
    keyPage: 'https://console.higgsfield.ai',
    home: 'https://higgsfield.ai',
    quotesEachCall: true,
  },
  'openai-compatible': {
    group: 'protocol',
    wire: 'openai-images',
    name: 'OpenAI-compatible',
  },
};

/** Whether a provider quotes the price of each call before it is sent ({@link RemoteProviderFacts.quotesEachCall}); false for a connection of a protocol. */
export const quotesEachCall = (provider: string): boolean =>
  isRemoteProviderId(provider) && REMOTE_PROVIDER_FACTS[provider].quotesEachCall === true;

/**
 * What a manifest says of a model that runs on a provider's server: whose, and the provider's own id of the model (`fal-ai/flux/dev`,
 * which the adapter's id cannot hold). `price` is what the provider publishes for a call of a model written in a row as data (a size
 * it does not name has no known price); a model whose price is read from the provider has none here. A manifest with `remote` has no
 * `sources` and no `loras`.
 */
export const ManifestRemoteSchema = z.strictObject({
  provider: RemoteConnectionIdSchema,
  endpoint: z.string().min(1).max(200),
  price: ProviderPriceSchema.optional(),
  /** The sizes the service takes, where it takes a list: a frame is drawn at the nearest listed one, and priced by it. */
  sizes: SizeListSchema.optional(),
});
/** What a manifest says of a model that runs on a provider's server. */
export type ManifestRemote = z.infer<typeof ManifestRemoteSchema>;

/**
 * What a model's row shows of it: it runs on this provider's server, so a frame of it spends money and the model needs the provider's key.
 * Absent on a local model.
 */
export const ModelRemoteSchema = z.object({
  provider: RemoteConnectionIdSchema,
  /** The connection's type, which the menu and the settings draw a logo and a name by. */
  type: RemoteConnectionIdSchema,
  /** The sizes the service takes, where it takes a list (as the manifest says): the panel prices a frame by the listed size it is drawn at. */
  sizes: SizeListSchema.optional(),
  /** What one call of the model costs, once the provider has said; absent while the price is unknown. */
  price: ProviderPriceSchema.optional(),
});
/** What a model's row shows of a remote model. */
export type ModelRemote = z.infer<typeof ModelRemoteSchema>;

/**
 * The server that made a frame and the id it gave the call, in the sidecar and the frame: absent on a local frame. The id is the
 * provider's own, so a charge can be found at the provider.
 */
export const FrameProviderSchema = z.object({
  id: RemoteConnectionIdSchema,
  /** The connection's type; absent on a sidecar written before types, which reads as it did. */
  type: RemoteConnectionIdSchema.optional(),
  requestId: z.string().min(1).max(200).optional(),
});
/** The server that made a frame. */
export type FrameProvider = z.infer<typeof FrameProviderSchema>;

/**
 * Why a call to a provider failed (`PROVIDER_FAILED`'s `details.reason`): `auth` the key is wrong, `balance` no credit is left, `rate-limit`
 * the provider answered 429, `refused` the provider flagged the picture (it is never filed), `unreachable` no answer or a 5xx,
 * `timeout` the deadline passed, `interrupted` the studio restarted during the call (the call may have been charged), `redirected` the
 * server answered a call that carries the key with a move to another address (a keyed call follows no redirect; `details.to` names the
 * host it pointed at), `other` the rest.
 */
export const PROVIDER_FAILURE_REASONS = [
  'auth',
  'balance',
  'rate-limit',
  'refused',
  'unreachable',
  'timeout',
  'interrupted',
  'redirected',
  'other',
] as const;
/** Why a call to a provider failed. */
export const ProviderFailureReasonSchema = z.enum(PROVIDER_FAILURE_REASONS);
/** Why a call to a provider failed. */
export type ProviderFailureReason = z.infer<typeof ProviderFailureReasonSchema>;

/** The longest `message` of a provider failure: the provider's own line, cut. */
export const PROVIDER_MESSAGE_MAX = 200;

/**
 * The details of a `PROVIDER_FAILED` error; other keys are allowed and kept. `message` is the provider's own line (one line, at most
 * {@link PROVIDER_MESSAGE_MAX} characters), never a field of the request and never the key.
 */
export const ProviderFailedDetailsSchema = z.looseObject({
  provider: RemoteConnectionIdSchema,
  reason: ProviderFailureReasonSchema,
  message: z.string().max(PROVIDER_MESSAGE_MAX).optional(),
  /** The host a `redirected` answer pointed at: a host alone, never the address's path or query. */
  to: z.string().max(PROVIDER_MESSAGE_MAX).optional(),
});
/** The details of a `PROVIDER_FAILED` error. */
export type ProviderFailedDetails = z.infer<typeof ProviderFailedDetailsSchema>;

/** A provider's key as `settings.set` takes it: a source key's text (trimmed, visible ASCII, at most {@link SOURCE_KEY_MAX}); `''` forgets it. */
const ProviderKeyTextSchema = SourceKeysPatchSchema.shape.huggingface.unwrap();

/**
 * One provider as `settings.get` shows it: whether its key is stored (the text never leaves the server). A provider is connected
 * while its key is stored; only a connected provider is listed and called.
 */
export const CloudProviderSchema = z.strictObject({
  id: RemoteServiceIdSchema,
  keySet: z.boolean(),
});
/** One provider as `settings.get` shows it. */
export type CloudProvider = z.infer<typeof CloudProviderSchema>;

/** The most models one connection holds, and the longest a model's name is: the service's own ids, as it lists them. */
export const CONNECTION_MODELS_MAX = 200;
const ConnectionModelsSchema = z.array(z.string().min(1).max(200)).max(CONNECTION_MODELS_MAX);

/**
 * The address of a protocol's connection as the person typed it, kept as typed: trimmed, its trailing slashes dropped, an `http` or `https`
 * address (a service on his own network has no certificate). Another address is another connection.
 */
export const ConnectionAddressSchema = z
  .string()
  .trim()
  .max(200)
  .transform((text) => text.replace(/\/+$/, ''))
  .pipe(z.url({ protocol: /^https?$/ }));

/**
 * The host a connection's stored address names, which names the connection and its models; the address itself when it names none (a
 * hand-edited file), so no stored address can break a read of the settings or the models.
 */
export const connectionHostOf = (address: string): string => {
  let host = '';
  try {
    host = new URL(address).host;
  } catch {
    // not an address: the text itself names the connection, so he can still see and remove it
  }
  return host === '' ? address : host;
};

/** What a connection is as `settings.get` shows it: never its key. `host` is the address's host, which names it in the «Модель» menu. */
export const CloudConnectionSchema = z.strictObject({
  id: RemoteConnectionIdSchema,
  type: RemoteProtocolIdSchema,
  host: z.string().min(1),
  address: z.string().min(1),
  models: ConnectionModelsSchema,
});
/** One connection of a protocol as `settings.get` shows it. */
export type CloudConnection = z.infer<typeof CloudConnectionSchema>;

/**
 * What `cloud.check` is asked: a new connection by its type, address and key, or a stored one by its id (its stored key is used and never
 * sent back).
 */
export const CloudCheckInputSchema = z.union([
  z.strictObject({
    type: RemoteProtocolIdSchema,
    address: ConnectionAddressSchema,
    key: ProviderKeyTextSchema.min(1),
  }),
  z.strictObject({ id: RemoteConnectionIdSchema }),
]);
/** What `cloud.check` is asked. */
export type CloudCheckInput = z.input<typeof CloudCheckInputSchema>;

/**
 * What a service answered to `GET {address}/models`: `listed` is false when it has no list (a 404), and then `models` is empty and the
 * person names the models by hand; otherwise `models` are the service's own ids, in its order.
 */
export const CloudCheckSchema = z.object({
  listed: z.boolean(),
  models: z.array(z.string().min(1).max(200)),
});
/** What a service answered to the check of a connection. */
export type CloudCheck = z.infer<typeof CloudCheckSchema>;

/**
 * The `cloud` section as `settings.get` shows it: one row per named service in {@link REMOTE_SERVICE_IDS}'s order, the connections of the
 * protocols, and whether an agent may start a paid call. `agentsMaySpend` is false until the user sets it. `limit` is the monthly spending
 * limit (absent: none), `spent` this calendar month's sum of the paid calls and `left` what remains under the limit (absent with it).
 */
export const CloudSettingsSchema = z.strictObject({
  providers: z.array(CloudProviderSchema),
  connections: z.array(CloudConnectionSchema),
  /** The connection type chosen in the cloud settings (see {@link activeProviderOf}); absent while none is connected. */
  active: RemoteProviderIdSchema.optional(),
  agentsMaySpend: z.boolean(),
  limit: z.number().positive().optional(),
  spent: z.number().nonnegative(),
  left: z.number().nonnegative().optional(),
});
/** The `cloud` section as `settings.get` shows it. */
export type CloudSettings = z.infer<typeof CloudSettingsSchema>;

/**
 * The connection type chosen in the cloud settings, whose models the model menu lists: the stored choice while its key is stored, else the
 * first connected type in {@link REMOTE_PROVIDER_IDS}'s order; none while none is connected. `connected` is the set of types whose key is stored.
 */
export const activeProviderOf = (
  stored: string | undefined,
  connected: ReadonlySet<string>,
): RemoteProviderId | undefined =>
  REMOTE_PROVIDER_IDS.find((id) => id === stored && connected.has(id)) ??
  REMOTE_PROVIDER_IDS.find((id) => connected.has(id));

/** What the `cloud` section shows before the user touches it. */
export const DEFAULT_CLOUD_SETTINGS: CloudSettings = {
  providers: REMOTE_SERVICE_IDS.map((id) => ({ id, keySet: false })),
  connections: [],
  agentsMaySpend: false,
  spent: 0,
};

/** The largest monthly limit the settings take, in the currency of the prices: a typo of a zero too many is refused, not stored. */
export const SPEND_LIMIT_MAX = 100_000;

/**
 * A change of the `cloud` section; a missing key stays: `keys` stores a named service's key (`''` forgets it, which ends the connection),
 * `limit` sets the monthly spending limit (`null` takes it away), `active` chooses the connection type the model menu lists (a type that is
 * not connected is ignored; storing a type's first key chooses it). A protocol's connections: `connect` makes one (the studio asks the
 * service for its models with the key first, and stores nothing when it is refused or unreachable), `connectionModels` replaces the models a
 * connection holds, `connectionKey` replaces its key (checked the same way) and `disconnect` removes it with its key. It is set from the PC
 * only and refused to an agent.
 */
export const CloudSettingsPatchSchema = z.strictObject({
  keys: z.partialRecord(RemoteServiceIdSchema, ProviderKeyTextSchema).optional(),
  connect: z
    .strictObject({
      type: RemoteProtocolIdSchema,
      address: ConnectionAddressSchema,
      key: ProviderKeyTextSchema.min(1),
      models: ConnectionModelsSchema.default([]),
    })
    .optional(),
  connectionModels: z
    .strictObject({ id: RemoteConnectionIdSchema, models: ConnectionModelsSchema })
    .optional(),
  connectionKey: z
    .strictObject({ id: RemoteConnectionIdSchema, key: ProviderKeyTextSchema.min(1) })
    .optional(),
  disconnect: RemoteConnectionIdSchema.optional(),
  active: RemoteProviderIdSchema.optional(),
  agentsMaySpend: z.boolean().optional(),
  limit: z.number().positive().max(SPEND_LIMIT_MAX).nullable().optional(),
});
/** A change of the `cloud` section. */
export type CloudSettingsPatch = z.input<typeof CloudSettingsPatchSchema>;

/** One optional stored key per named service, made from {@link REMOTE_SERVICE_IDS}: a service joins the table and its key is kept, never stripped. */
const STORED_KEYS = Object.fromEntries(
  REMOTE_SERVICE_IDS.map((id) => [id, z.string().min(1).max(SOURCE_KEY_MAX).optional()]),
) as Record<RemoteServiceId, z.ZodOptional<z.ZodString>>;

/** A connection of a protocol as `config.json` holds it: the key itself and the models picked from the service. */
export const ConnectionFileSchema = z.object({
  id: RemoteConnectionIdSchema,
  type: RemoteProtocolIdSchema,
  address: z.string().min(1).max(200),
  key: z.string().min(1).max(SOURCE_KEY_MAX),
  models: ConnectionModelsSchema,
});
/** A connection of a protocol as `config.json` holds it. */
export type ConnectionFile = z.infer<typeof ConnectionFileSchema>;

/**
 * The `cloud` section as `config.json` holds it: each service's key itself at its id, never empty (a forgotten key has no entry), the
 * protocols' connections with `connectionsMade`, the counter their ids come from (it only grows, so an id is never used twice), and
 * the agents' switch when on. A file from before the connections had no switch may still hold a list of switched-off providers: it is
 * not part of the shape, so it loads and is dropped (an object strips what it does not name), and a stored key means connected.
 */
export const CloudFileSchema = z.object({
  ...STORED_KEYS,
  connections: z.array(ConnectionFileSchema).optional(),
  connectionsMade: z.number().int().nonnegative().optional(),
  // a type the studio no longer runs reads as none chosen, never as a config that fails to load
  active: RemoteProviderIdSchema.optional().catch(undefined),
  agentsMaySpend: z.boolean().optional(),
  limit: z.number().positive().max(SPEND_LIMIT_MAX).optional(),
});
/** The `cloud` section as `config.json` holds it. */
export type CloudFile = z.infer<typeof CloudFileSchema>;

/**
 * What a manifest with a `remote` block must not carry, as cross-field issues: a remote model has no files on this PC, so no
 * `sources`, `loras` or `catalog`. Empty for a manifest with no `remote`.
 */
export const remoteManifestIssues = (manifest: {
  readonly remote?: unknown;
  readonly sources?: unknown;
  readonly loras?: unknown;
  readonly catalog?: unknown;
}): { path: string[]; message: string }[] =>
  manifest.remote === undefined
    ? []
    : (['sources', 'loras', 'catalog'] as const)
        .filter((key) => manifest[key] !== undefined)
        .map((key) => ({ path: [key], message: `A remote model has no ${key}` }));

/**
 * The payload of a remote model's `EngineJob` (the adapter writes it, the provider's engine reads it): the provider's own id of
 * the model and the input it takes, as the provider's API wants it. Nothing else may ride in it.
 */
export const RemoteJobPayloadSchema = z.strictObject({
  endpoint: z.string().min(1).max(200),
  input: z.record(z.string(), z.unknown()),
});
/** The payload of a remote model's `EngineJob`. */
export type RemoteJobPayload = z.infer<typeof RemoteJobPayloadSchema>;
