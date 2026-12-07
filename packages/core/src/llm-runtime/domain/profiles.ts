import { LLM_SAMPLING_DEFAULTS } from '@onart/contracts';

import type { LlmContext, LlmModelOverrides, LlmParams, LlmProfileId } from '@onart/contracts';

// The family profiles (level 1 of the three parameter levels) and `resolveSampling`, which a call
// uses to merge them with the model's own values (level 2) and the request's (level 3, 3.49).

/** The sampling values a layer sets; a field it leaves out is not its to decide. */
export interface SamplingPick {
  readonly temperature?: number;
  readonly topP?: number;
  readonly topK?: number;
  readonly minP?: number;
  readonly presencePenalty?: number;
}

/** A complete set of sampling values: what a slider shows. */
export interface SamplingValues {
  readonly temperature: number;
  readonly topP: number;
  readonly topK: number;
  readonly minP: number;
  readonly presencePenalty: number;
}

/** A model family's recommended parameters and the architectures (the GGUF `general.architecture`) it covers. */
export interface FamilyProfile {
  readonly id: LlmProfileId;
  readonly architectures: readonly string[];
  /**
   * The cells the model card's recommendation names. A «—» cell is absent: it means llama.cpp's own default
   * (`LLM_SAMPLING_DEFAULTS`), which is shown on the slider but sent only when someone overrides it.
   */
  readonly sampling: SamplingPick & { readonly temperature: number };
}

/** Every profile gets this context (tokens) until the user changes it. */
const DEFAULT_LLM_CONTEXT: LlmContext = 8192;

/** Every other model («Загальні»): no architecture of its own, and the temperature is the only cell the profile names. */
const GENERAL: FamilyProfile = { id: 'general', architectures: [], sampling: { temperature: 0.7 } };

/** The profiles, in the order of the spec's table, «Загальні» last. */
export const LLM_PROFILES: readonly FamilyProfile[] = [
  {
    id: 'qwen35',
    architectures: ['qwen35', 'qwen3', 'qwen3vl'],
    sampling: { temperature: 0.7, topP: 0.8, topK: 20, minP: 0, presencePenalty: 1.0 },
  },
  {
    id: 'gemma4',
    architectures: ['gemma4', 'gemma3', 'gemma3n'],
    sampling: { temperature: 1.0, topP: 0.95, topK: 64, minP: 0, presencePenalty: 0 },
  },
  {
    id: 'ministral3',
    architectures: ['mistral3', 'mistral'],
    sampling: { temperature: 0.1, topP: 0.95, minP: 0, presencePenalty: 0 },
  },
  GENERAL,
];

/** The profile of a model by its architecture (case ignored); an unknown or missing one gets «Загальні». */
export function profileOf(architecture: string | undefined): FamilyProfile {
  const wanted = architecture?.toLowerCase();
  return (
    LLM_PROFILES.find(
      (profile) => wanted !== undefined && profile.architectures.includes(wanted),
    ) ?? GENERAL
  );
}

/** A profile by its id. */
export function profileById(id: LlmProfileId): FamilyProfile {
  return LLM_PROFILES.find((profile) => profile.id === id) ?? GENERAL;
}

const SAMPLING_KEYS = ['temperature', 'topP', 'topK', 'minP', 'presencePenalty'] as const;

/** Only the sampling fields of an overrides record. */
const samplingOf = (overrides: LlmModelOverrides | SamplingPick | undefined): SamplingPick => {
  const picked: Record<string, number> = {};
  for (const key of SAMPLING_KEYS) {
    const value = overrides?.[key];
    if (value !== undefined) {
      picked[key] = value;
    }
  }
  return picked;
};

/** What {@link resolveSampling} gives back. */
export interface ResolvedSampling {
  /** Every value, a «—» cell filled from llama.cpp's defaults: what the sliders show. */
  readonly params: SamplingValues;
  /**
   * What goes on the request: the temperature always, the others only where the profile names a value or the
   * lead (level 2) or the request (level 3) overrides it. A value left out is llama.cpp's own default.
   */
  readonly send: SamplingPick & { readonly temperature: number };
}

/**
 * Merges the three layers of sampling values: the family profile's recommendation, the model's own
 * overrides, then the request's. A later layer wins field by field. `params` is complete (the sliders' value and
 * notch); `send` holds only what some layer set, so a «—» profile cell is never sent unless overridden.
 * The request layer is a helper call's own values (3.49, the argument of `LlmSettingsSource`).
 */
export function resolveSampling(
  recommended: SamplingPick & { readonly temperature: number },
  model?: LlmModelOverrides | SamplingPick,
  request?: LlmModelOverrides | SamplingPick,
): ResolvedSampling {
  const send = { ...recommended, ...samplingOf(model), ...samplingOf(request) };
  return { params: { ...LLM_SAMPLING_DEFAULTS, ...send }, send };
}

/** The profile's recommendation as a full set of parameters (level 1): what the card's notch marks. */
export function recommendedParams(profile: FamilyProfile): LlmParams {
  return {
    context: DEFAULT_LLM_CONTEXT,
    ...resolveSampling(profile.sampling).params,
  };
}

/** A model's parameters now (level 2 over level 1): the profile's, with the user's overrides on top. */
export function effectiveParams(profile: FamilyProfile, overrides?: LlmModelOverrides): LlmParams {
  return {
    context: overrides?.context ?? DEFAULT_LLM_CONTEXT,
    ...resolveSampling(profile.sampling, overrides).params,
  };
}
