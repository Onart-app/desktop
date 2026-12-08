import { z } from 'zod';

// The studio-run models' own values (context, sampling, layers, projector) and the ladders and ranges they are offered from; `settings.ts`
// exports this file whole.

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
