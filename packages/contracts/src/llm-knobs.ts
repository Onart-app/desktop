import { z } from 'zod';

/**
 * The sampling knobs an OpenAI-compatible server may report as configurable, in the order a page draws them: the keys of
 * `LLM_SAMPLING_RANGES`, which owns their range and step (no server reports a range).
 */
export const LLM_KNOB_KEYS = ['temperature', 'topP', 'topK', 'minP', 'presencePenalty'] as const;
/** One sampling knob a server may report. */
export type LlmKnobKey = (typeof LLM_KNOB_KEYS)[number];

/** The field of a chat request, and of a server's report of its parameters, each knob goes by. */
export const LLM_KNOB_FIELDS = {
  temperature: 'temperature',
  topP: 'top_p',
  topK: 'top_k',
  minP: 'min_p',
  presencePenalty: 'presence_penalty',
} as const satisfies Record<LlmKnobKey, string>;

/** One knob a server reported for its model, with the default it reported for it (absent when it named none). */
export const LlmKnobSchema = z.strictObject({
  key: z.enum(LLM_KNOB_KEYS),
  default: z.number().optional(),
});
/** One knob a server reported for its model. */
export type LlmKnob = z.infer<typeof LlmKnobSchema>;

/** Why an assistant server's answer failed: its key refused, no answer in time, no answer at all (or a failure of its own), else `other`. */
export const LLM_FAILURE_REASONS = ['auth', 'timeout', 'unreachable', 'other'] as const;
/** Why an assistant server's answer failed. */
export type LlmFailureReason = (typeof LLM_FAILURE_REASONS)[number];

/**
 * Output of `settings.testLlm`: whether the configured server answered `/models`, the model ids
 * it listed, or one human line saying why not. A dead server is `ok: false`, not an API error. `knobs` are the sampling knobs the
 * server reports as configurable for the chosen model (none when it reports none or no model is chosen) and `priced` says
 * whether it reports what a call costs; the studio always fills both, a client written before them reads their absence as none and no.
 */
export const LlmTestResultSchema = z.strictObject({
  ok: z.boolean(),
  models: z.array(z.string()).optional(),
  error: z.string().optional(),
  /** Why the server did not answer, beside `error`'s line: what the SPA words; absent while it answers. */
  reason: z.enum(LLM_FAILURE_REASONS).optional(),
  knobs: z.array(LlmKnobSchema).optional(),
  priced: z.boolean().optional(),
});
/** Output of `settings.testLlm`. */
export type LlmTestResult = z.infer<typeof LlmTestResultSchema>;
