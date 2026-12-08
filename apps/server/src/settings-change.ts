import { AppError, isRecord } from '@onart/contracts';
import { z } from 'zod';

import { parseConfigFile, readConfigFile } from './config.ts';
import { withPickedEngineHome } from './engine-pick.ts';
import { accessPart, accessRefusal, accessWrite } from './settings-access.ts';
import { agentFile, mcpPortRefusal } from './settings-agent.ts';
import { deviceRefusal, devicesPart } from './settings-devices.ts';
import { engineFile, engineFlagsRefusal } from './settings-engine.ts';
import { historyFile } from './settings-history.ts';
import { keysFile } from './settings-hotkeys.ts';
import { llmFlagsRefusal, llmFlagWords, llmRecommended, localSection } from './settings-llm.ts';
import { llmServersFile, SERVER_KEYS, withoutKeys } from './settings-llm-servers.ts';
import { memoryFile, memoryPatchRefusal, memorySettingsOf } from './settings-memory.ts';
import type { PartTypeOf } from './settings-memory.ts';
import { modelsFile, paramsRefusal, variantRefusal } from './settings-models.ts';
import { helpersFile, helpersRefusal } from './settings-helpers.ts';
import { previewsFile } from './settings-previews.ts';
import { promptsPart } from './settings-prompts.ts';
import { remoteFile } from './settings-remote.ts';
import { cloudFile } from './settings-cloud.ts';
import { sourceKeysFile } from './settings-source-keys.ts';
import { storageFile } from './settings-storage.ts';
import { updateFile, updateWithoutOldKey } from './settings-update.ts';

import type { PathsConfig, StudioConfig } from './config.ts';
import type { PathKey, PathRefusal } from './paths-policy.ts';
import type { EngineFlagNames } from '@onart/infra';
import type { AccessPatch, AccessWrite } from './settings-access.ts';
import type { AgentPatch } from './settings-agent.ts';
import type { DevicesPatch } from './settings-devices.ts';
import type { LlmHooksRef, LlmPatch, Recommended } from './settings-llm.ts';
import type { ManifestOf, ModelsPatch } from './settings-models.ts';
import type {
  MemorySettings,
  NetworkSettingsPatchSchema,
  PathsSettingsPatchSchema,
  SettingsSetInput,
} from '@onart/contracts';

/** A validated change of the network section (hosts already lowercased and deduplicated; `lan` and `port` as given). */
type NetworkPatch = z.output<typeof NetworkSettingsPatchSchema>;

/** A validated change of the paths section (folders already tidied; an empty one forgets the key). */
type PathsPatch = z.output<typeof PathsSettingsPatchSchema>;

/** What `settings.set` may change. */
export interface ConfigPatch extends Pick<
  SettingsSetInput,
  | 'memory'
  | 'history'
  | 'keys'
  | 'previews'
  | 'helpers'
  | 'engine'
  | 'prompts'
  | 'remote'
  | 'storage'
  | 'sourceKeys'
  | 'update'
  | 'cloud'
> {
  llm?: LlmPatch | undefined;
  network?: NetworkPatch | undefined;
  paths?: PathsPatch | undefined;
  devices?: DevicesPatch | undefined;
  models?: ModelsPatch | undefined;
  agent?: AgentPatch | undefined;
  access?: AccessPatch | undefined;
}

/**
 * Judges the folders a change names, against the config in force: the first refusal as one
 * human line with the key it concerns, or undefined when all are fine.
 */
export type PathsJudge = (
  candidate: PathsConfig,
  keys: readonly PathKey[],
  config: StudioConfig,
) => PathRefusal | undefined;

/** `make(value)` when a patch names the key, nothing when it does not. */
export const given = <T>(value: T | undefined, make: (value: T) => object): object =>
  value === undefined ? {} : make(value);

/** A stored section with the patch on top; an empty `model`, `apiKey` or folder removes the key. */
const applyPatch = (stored: unknown, patch: object): Record<string, unknown> => {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  const forgotten = new Set(entries.filter(([, value]) => value === '').map(([key]) => key));
  const merged = { ...(isRecord(stored) ? stored : {}), ...Object.fromEntries(entries) };
  return Object.fromEntries(Object.entries(merged).filter(([key]) => !forgotten.has(key)));
};

/**
 * The keys of `config.json` the network section writes: the extra hosts at the top, `lan` in
 * `network`, the port as `ports.server`. Nothing for a key the patch does not name.
 */
const networkFile = (
  root: Record<string, unknown>,
  patch: NetworkPatch | undefined,
): Record<string, unknown> => ({
  ...given(patch?.allowedHosts, (allowedHosts) => ({ allowedHosts })),
  ...given(patch?.lan, (lan) => ({ network: applyPatch(root.network, { lan }) })),
  ...given(patch?.port, (port) => ({ ports: applyPatch(root.ports, { server: port }) })),
});

/** The `llm` section of `config.json` after a change: the assistant's servers by `llmServersFile`, the rest key by key. */
const llmFile = (
  stored: unknown,
  patch: LlmPatch,
  recommended: Recommended,
): Record<string, unknown> => {
  const { local, flags, monthlyLimit } = patch;
  const base = applyPatch(llmServersFile(stored, patch), {
    ...withoutKeys(patch, [...SERVER_KEYS, 'local', 'flags', 'monthlyLimit']),
    // the flags are stored as one line of single-spaced words; an empty line forgets them
    ...given(flags, (line) => ({ flags: llmFlagWords(line).join(' ') })),
    // a limit set to `null`, and a sampling with no value left, are forgotten as an empty text is
    ...given(monthlyLimit, (limit) => ({ monthlyLimit: limit ?? '' })),
  });
  return local === undefined
    ? base
    : { ...base, local: localSection(base.local, local, recommended) };
};

/** The «Застосунок» sections of the file after a change: the history's depth and the keys' switch. */
const appSections = (
  root: Record<string, unknown>,
  patch: ConfigPatch,
): Record<string, unknown> => ({
  ...(patch.history === undefined ? {} : { history: historyFile(root.history, patch.history) }),
  ...(patch.keys === undefined ? {} : { keys: keysFile(root.keys, patch.keys) }),
});

/**
 * `config.json`'s content with `patch` on top. Keys the patch does not name (`ports`,
 * `llm.timeoutMs`, `paths.models`...) stay as they were.
 */
const patchFile = (
  root: Record<string, unknown>,
  patch: ConfigPatch,
  context: {
    manifestOf: ManifestOf;
    recommended: Recommended;
    /** What `access` writes (the password's hash is made before the file is touched), or none. */
    access: AccessWrite | undefined;
    /** The idle minutes an absent key reads as (the queue's): a change back to them removes the key. */
    absent: Pick<MemorySettings, 'idleToRamMinutes' | 'idleOutMinutes'>;
    /** The load type of a part's key, when the memory table knows it. */
    partTypeOf: PartTypeOf;
    /** The prompts section the studio holds now: the base of a stored one that does not parse as it stands. */
    prompts: StudioConfig['prompts'];
  },
): Record<string, unknown> => ({
  ...root,
  ...(patch.memory === undefined
    ? {}
    : { memory: memoryFile(root.memory, patch.memory, context.absent, context.partTypeOf) }),
  ...appSections(root, patch),
  ...(patch.previews === undefined
    ? {}
    : { previews: previewsFile(root.previews, patch.previews) }),
  ...(patch.helpers === undefined ? {} : { helpers: helpersFile(root.helpers, patch.helpers) }),
  ...(patch.engine === undefined ? {} : { engine: engineFile(root.engine, patch.engine) }),
  ...promptsPart(root.prompts, patch.prompts, context.prompts),
  ...(patch.remote === undefined ? {} : { remote: remoteFile(root.remote, patch.remote) }),
  ...(patch.sourceKeys === undefined
    ? {}
    : { sourceKeys: sourceKeysFile(root.sourceKeys, patch.sourceKeys) }),
  ...(patch.update === undefined
    ? updateWithoutOldKey(root.update)
    : { update: updateFile(root.update, patch.update) }),
  ...given(patch.cloud, (cloud) => ({ cloud: cloudFile(root.cloud, cloud) })),
  ...given(patch.storage, (storage) => ({ storage: storageFile(root.storage, storage) })),
  ...(patch.llm === undefined ? {} : { llm: llmFile(root.llm, patch.llm, context.recommended) }),
  ...networkFile(root, patch.network),
  ...(patch.paths === undefined ? {} : { paths: applyPatch(root.paths, patch.paths) }),
  ...devicesPart(root.devices, patch, context.manifestOf),
  ...(patch.models === undefined
    ? {}
    : { models: modelsFile(root.models, patch.models, context.manifestOf) }),
  ...(patch.agent === undefined ? {} : { agent: agentFile(root.agent, patch.agent) }),
  ...accessPart(root.access, context.access),
});

/** The whole config the file would hold after a change, or the `INVALID_INPUT` that names each bad key. */
export const validated = (file: string, changed: Record<string, unknown>) => {
  // the file may hold keys a newer build wrote: they are read past here and stay in `changed`, which is what is written
  const parsed = parseConfigFile(changed);
  if (!parsed.success) {
    throw new AppError(
      'INVALID_INPUT',
      `${file} would be invalid after this change:\n${z.prettifyError(parsed.error)}`,
      { details: { file } },
    );
  }
  return parsed.data;
};

/** The `INVALID_INPUT` of a refused folder: its English line and the typed `details` (`key`, `reason`, `what`) the SPA words. */
const pathsRefusal = ({ key, message, reason, what }: PathRefusal): AppError =>
  new AppError('INVALID_INPUT', message, {
    details: { key: `paths.${key}`, reason, ...(what === undefined ? {} : { what }) },
  });

/** The paths a change sets to a folder (forgetting one is not judged). */
const pathKeysSet = (patch: PathsPatch | undefined): PathKey[] =>
  (['engine', 'models', 'gallery'] as const).filter((key) => {
    const value = patch?.[key];
    return value !== undefined && value !== '';
  });

/** A late-bound {@link PartTypeOf}: empty until the memory is wired (and in a settings store used alone), when a key's role tells its type. */
export interface PartTypesRef {
  current?: PartTypeOf | undefined;
}

/** What a change is judged against. */
export interface ChangeContext {
  /** `config.json`. */
  readonly file: string;
  /** The config in force. */
  readonly current: StudioConfig;
  readonly judgePaths: PathsJudge;
  /** The port the listener holds now. */
  readonly listeningPort: () => number;
  /** Whether a model exists and has a text encoder variant that runs on the CPU. */
  readonly canRunTextEncoderOnCpu: (model: string) => boolean;
  readonly manifestOf: ManifestOf;
  readonly llmHooks: LlmHooksRef;
  /** The memory table's load type of a part key (what a group's change clears); a key's role tells it while the memory is not wired. */
  readonly partTypes: PartTypesRef | undefined;
  /** The flag names the installed engine's parser lists (`undefined` when unknown): `engine.flags` is judged against them. */
  readonly engineFlagNames: () => EngineFlagNames | undefined;
  /** ComfyUI's home a config puts the studio on: a folder picked for `paths.engine` is resolved against the one in force. */
  readonly engineHome: (config: StudioConfig) => string;
  /** The homes `paths.engine` named before the one in force, this run: one picked again (an undo) is stored as it is, never re-resolved. */
  readonly engineHomesHeld: readonly string[];
}

/** The refusals that need no look at the file: a text encoder that cannot run on the CPU, a model file the registry does not have, an idle pair that inverts, the password switched on with none stored, a helper file that cannot be picked. */
const refuseBeforeRead = (patch: ConfigPatch, context: ChangeContext): void => {
  const refusal =
    deviceRefusal(patch.devices, context.canRunTextEncoderOnCpu) ??
    variantRefusal(patch.models, context.manifestOf) ??
    paramsRefusal(patch.models, context.manifestOf) ??
    memoryPatchRefusal(patch.memory, memorySettingsOf(context.current)) ??
    accessRefusal(patch.access, context.current) ??
    engineFlagsRefusal(patch.engine, context.engineFlagNames()) ??
    helpersRefusal(patch.helpers);
  if (refusal !== undefined) {
    throw refusal;
  }
};

/**
 * The refusals only the parsed result can show: a folder the studio must not use, a port the MCP server may not share with the
 * studio or the engine. Throws the first as `INVALID_INPUT`; touches nothing.
 */
const refuseParsed = (
  parsed: Pick<StudioConfig, 'paths' | 'ports' | 'agent'>,
  patch: ConfigPatch,
  context: ChangeContext,
): void => {
  const refusal = context.judgePaths(parsed.paths, pathKeysSet(patch.paths), context.current);
  if (refusal !== undefined) {
    throw pathsRefusal(refusal);
  }
  const clash = mcpPortRefusal(parsed, patch, context.listeningPort());
  if (clash !== undefined) {
    throw clash;
  }
};

/**
 * Judges `patch` against the config in force and the file as it stands: the content `config.json` would hold and the whole
 * config that makes. Throws the first refusal; nothing is written.
 */
export const prepareChange = async (context: ChangeContext, asked: ConfigPatch) => {
  // a folder picked for «Рушій» is an engines root or ComfyUI's home: what is stored is always the home
  const patch = await withPickedEngineHome(
    asked,
    context.engineHome(context.current),
    context.engineHomesHeld,
  );
  refuseBeforeRead(patch, context);
  // the helper's flags are judged by the installed llama-server's own help, read once per file
  const llmRefusal = llmFlagsRefusal(patch.llm, await context.llmHooks.current?.flags.ensure());
  if (llmRefusal !== undefined) {
    throw llmRefusal;
  }
  const recommended = await llmRecommended(context.llmHooks.current, patch.llm);
  const raw = await readConfigFile(context.file);
  const changed = patchFile(isRecord(raw) ? raw : {}, patch, {
    manifestOf: context.manifestOf,
    recommended,
    access: await accessWrite(patch.access, context.current),
    absent: memorySettingsOf({ queue: context.current.queue }),
    partTypeOf: (key) => context.partTypes?.current?.(key),
    prompts: context.current.prompts,
  });
  const parsed = validated(context.file, changed);
  refuseParsed(parsed, patch, context);
  return { changed, parsed };
};
