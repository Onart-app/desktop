import {
  AppError,
  connectionHostOf,
  isRecord,
  llmModelKeyOf,
  LlmModelOverridesSchema,
} from '@onart/contracts';
import { LLAMA_FLAG_RULES, refuseEngineFlags, usableEngineFlags } from '@onart/infra';

import { llmFailureReason } from './llm-server-check.ts';
import { flagRefusalError } from './settings-engine.ts';

import type { LlmConfig } from './config.ts';
import type { EngineFlagFacts } from './settings-engine.ts';
import type { LlmInspection } from '@onart/core';
import type { EngineFlagNames } from '@onart/infra';
import type {
  LlmInstalled,
  LlmSettings,
  LlmParams,
  LlmSettingsPatchSchema,
  LlmTask,
  LlmTestResult,
} from '@onart/contracts';
import type { z } from 'zod';

/** A validated partial change of the LLM section (the base URL already normalised). */
export type LlmPatch = z.output<typeof LlmSettingsPatchSchema>;

/**
 * What the settings ask of the studio's LLM runtime: the installed models, to judge `llm.local.active` and `llm.local.quants` and to
 * drop an override equal to the recommended value, and the news that the source or the models changed. The runtime is
 * built after the settings (it needs the scheduler), so `wire` binds this once it exists.
 */
export interface LlmSettingsHooks {
  /** The installed models with their family profile's recommended parameters and where each came from (a model's quants share it). */
  installed: () => Promise<readonly Pick<LlmInstalled, 'id' | 'recommended' | 'origin'>[]>;
  /** Tells the runtime that `llm.source` or `llm.local` changed; it queues a `load` lease when the server must move. */
  changed: (author: LlmTask['author']) => void;
  /** The helper's start flags (`llm.flags`): what the installed llama-server takes and what the running one was started with. */
  flags: LlmFlagHooks;
}

/** The runtime's side of `llm.flags`. */
export interface LlmFlagHooks extends EngineFlagFacts {
  /** Reads the names the installed llama-server takes (its `--help`, once per file) and answers them; undefined when they cannot be read. */
  ensure: () => Promise<EngineFlagNames | undefined>;
  /** The stored flags changed: a server that runs is ended once no call holds it and comes back with them at the next call. */
  changed: () => Promise<void>;
}

/** The helper's flag facts read live from its runtime: none while the runtime is not built. */
export const llmFlagFactsOf = (hooks: LlmHooksRef): EngineFlagFacts => ({
  known: () => hooks.current?.flags.known(),
  started: () => hooks.current?.flags.started() ?? null,
});

/** The words of a flags line, in order. */
export const llmFlagWords = (line: string | undefined): string[] =>
  (line ?? '').split(/\s+/).filter((word) => word !== '');

/** The words the next start passes: the stored ones the installed llama-server still takes, and the ones it dropped. */
export const llmFlagsToStart = (line: string | undefined, known: EngineFlagNames | undefined) =>
  usableEngineFlags(llmFlagWords(line), known, LLAMA_FLAG_RULES);

/** `llm.flags` and what it does now, as the settings show them. */
const llmFlagSettings = (
  line: string | undefined,
  facts: EngineFlagFacts,
): Pick<LlmSettings, 'flags' | 'flagsFacts'> => {
  const { kept, dropped } = llmFlagsToStart(line, facts.known());
  const started = facts.started();
  return {
    flags: llmFlagWords(line).join(' '),
    flagsFacts: {
      pending: started !== null && started.join('\0') !== kept.join('\0'),
      dropped: [...dropped],
    },
  };
};

/** The `llm` section in force as `settings.get` shows it: no key, the assistant's servers (each saying only whether its key is stored), the values set for the server in use, its limit and this month's spend of the assistant. */
export const llmSettingsOf = (
  llm: LlmConfig,
  flags: EngineFlagFacts,
  spent: number,
): LlmSettings => ({
  baseUrl: llm.baseUrl,
  ...(llm.model === undefined ? {} : { model: llm.model }),
  apiKeySet: llm.apiKey !== undefined,
  servers: llm.servers.map(({ id, address, key, model }) => ({
    id,
    address,
    host: connectionHostOf(address),
    keySet: key !== undefined,
    ...(model === undefined ? {} : { model }),
  })),
  ...(llm.active === undefined ? {} : { active: llm.active }),
  temperature: llm.temperature,
  ...(llm.sampling === undefined ? {} : { sampling: { ...llm.sampling } }),
  ...(llm.monthlyLimit === undefined ? {} : { monthlyLimit: llm.monthlyLimit }),
  ...(spent === 0 && llm.monthlyLimit === undefined ? {} : { spent }),
  source: llm.source,
  local: {
    ...(llm.local.active === undefined ? {} : { active: llm.local.active }),
    models: structuredClone(llm.local.models),
    ...(Object.keys(llm.local.quants).length === 0 ? {} : { quants: { ...llm.local.quants } }),
  },
  ...llmFlagSettings(llm.flags, flags),
});

/**
 * The refusal of the first word of a `llm.flags` change that llama-server would stop on or the studio keeps for itself (its own
 * words under every alias the installed help prints, the words that print and exit), by the installed llama-server's own `--help`;
 * `undefined` when the change names no flags or all pass.
 */
export const llmFlagsRefusal = (
  patch: LlmPatch | undefined,
  known: EngineFlagNames | undefined,
): AppError | undefined => {
  const refused =
    patch?.flags === undefined
      ? undefined
      : refuseEngineFlags(llmFlagWords(patch.flags), known, LLAMA_FLAG_RULES);
  return refused === undefined ? undefined : flagRefusalError('llm.flags', refused);
};

/**
 * Tells the runtime the flags changed, when the change names them and a runtime is bound; answers whether it acted. Never waits
 * for more than the runtime's own turn on the lane: the caller does not hold its answer for it.
 */
export const llmFlagsChanged = async (
  patch: LlmPatch | undefined,
  hooks: LlmSettingsHooks | undefined,
): Promise<boolean> => {
  if (patch?.flags === undefined || hooks === undefined) {
    return false;
  }
  await hooks.flags.changed();
  return true;
};

/** A late-bound {@link LlmSettingsHooks}: empty until `wire` has built the runtime (and in a settings store used alone). */
export interface LlmHooksRef {
  current?: LlmSettingsHooks | undefined;
}

/** The recommended parameters of the installed models a change may name, by id. */
export type Recommended = ReadonlyMap<string, LlmParams>;

/** The entries of `value` whose value is set. */
const definedOnly = (value: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));

/**
 * One model's stored overrides with `over` merged on top, key by key; a key set to the family profile's value is
 * dropped, so only departures are stored. A key the overrides no longer have (an old `device`) is dropped too, and so is a
 * key set to `null` (`gpuLayers`, `projector`: the pick forgotten, «Авто»).
 */
const mergedOverrides = (
  stored: unknown,
  over: object,
  recommended: LlmParams | undefined,
): Record<string, unknown> => {
  const merged = { ...(isRecord(stored) ? stored : {}), ...definedOnly(over) };
  return Object.fromEntries(
    Object.entries(merged).filter(
      ([key, value]) =>
        key in LlmModelOverridesSchema.shape &&
        value !== null &&
        (recommended === undefined || recommended[key as keyof LlmParams] !== value),
    ),
  );
};

/** The `llm.local.models` table after a patch: merged per model and key, `null` (or nothing left) removes a model. */
const modelsTable = (
  stored: unknown,
  patch: Record<string, object | null>,
  recommended: Recommended,
): Record<string, unknown> => {
  const table: Record<string, unknown> = { ...(isRecord(stored) ? stored : {}) };
  for (const [id, over] of Object.entries(patch)) {
    const merged = over === null ? {} : mergedOverrides(table[id], over, recommended.get(id));
    if (Object.keys(merged).length === 0) {
      Reflect.deleteProperty(table, id);
    } else {
      table[id] = merged;
    }
  }
  return table;
};

/** The `llm.local.quants` table after a patch: a model set to an id picks it, `null` forgets the pick. */
const quantsTable = (
  stored: unknown,
  patch: Readonly<Record<string, string | null>>,
): Record<string, unknown> => {
  const table: Record<string, unknown> = { ...(isRecord(stored) ? stored : {}) };
  for (const [model, id] of Object.entries(patch)) {
    if (id === null) {
      Reflect.deleteProperty(table, model);
    } else {
      table[model] = id;
    }
  }
  return table;
};

/** The `llm.local` object after a patch: `active` set (an empty one forgets it), `models` and `quants` merged. */
export const localSection = (
  stored: unknown,
  patch: NonNullable<LlmPatch['local']>,
  recommended: Recommended,
): Record<string, unknown> => {
  const kept = isRecord(stored) ? stored : {};
  const others = Object.fromEntries(
    Object.entries(kept).filter(([key]) => key !== 'active' && key !== 'quants'),
  );
  const active = patch.active ?? kept.active;
  const quants = patch.quants === undefined ? kept.quants : quantsTable(kept.quants, patch.quants);
  return {
    ...others,
    ...(active === undefined || active === '' ? {} : { active }),
    models:
      patch.models === undefined
        ? (kept.models ?? {})
        : modelsTable(kept.models, patch.models, recommended),
    ...(isRecord(quants) && Object.keys(quants).length > 0 ? { quants } : {}),
  };
};

/** The refusal of a value of `llm.local` that names no installed file (`key` the setting, `id` the value). */
const notInstalled = (key: string, id: string): AppError =>
  new AppError('INVALID_INPUT', `${id} is not an installed model`, {
    details: { key, reason: 'not-installed' },
  });

/** The first pick of `quants` that is no installed quant of the model it is set for. */
const strayQuant = (
  quants: Readonly<Record<string, string | null>> | undefined,
  installed: readonly Pick<LlmInstalled, 'id' | 'origin'>[],
): string | undefined =>
  Object.entries(quants ?? {}).find(
    ([model, id]) =>
      id !== null && !installed.some((one) => one.id === id && llmModelKeyOf(one) === model),
  )?.[1] ?? undefined;

/**
 * The recommended parameters of the installed models, when a change names `llm.local`: `active` must be an installed id
 * (`INVALID_INPUT`, `details.key` `llm.local.active`, `reason` `not-installed`), each pick of `quants` an installed quant of the
 * model it is set for (`details.key` `llm.local.quants`), and an override equal to the recommended value is not stored. Without a
 * runtime to ask (a settings store used alone) nothing is checked.
 * @throws AppError `INVALID_INPUT` for an `active` or a quant pick that is not installed
 */
export const llmRecommended = async (
  hooks: LlmSettingsHooks | undefined,
  patch: LlmPatch | undefined,
): Promise<Recommended> => {
  if (hooks === undefined || patch?.local === undefined) {
    return new Map();
  }
  const installed = await hooks.installed();
  const { active, quants } = patch.local;
  if (active !== undefined && active !== '' && !installed.some((model) => model.id === active)) {
    throw notInstalled('llm.local.active', active);
  }
  const stray = strayQuant(quants, installed);
  if (stray !== undefined) {
    throw notInstalled('llm.local.quants', stray);
  }
  return new Map(installed.map((model) => [model.id, model.recommended]));
};

/**
 * What `settings.testLlm` answers: the models the server lists with the knobs it reports for the chosen one and whether it prices its
 * calls, or why it could not be asked.
 */
export const testedLlm = async (inspect: () => Promise<LlmInspection>): Promise<LlmTestResult> => {
  try {
    const { models, knobs, priced } = await inspect();
    return { ok: true, models, knobs, priced };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      reason: llmFailureReason(error),
      knobs: [],
      priced: false,
    };
  }
};
