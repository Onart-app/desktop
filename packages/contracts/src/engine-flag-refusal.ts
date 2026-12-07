import { z } from 'zod';

/**
 * Why the studio refuses a word of the extra engine flags (`settings.set` `engine.flags`): the `details.reason` of that
 * `INVALID_INPUT`. The SPA words each reason itself; the server's English message is for the CLI and agents.
 * - `managed`: the launcher sets or forbids the flag (the engine's folders, port, address, custom nodes, agent host).
 * - `studio`: the studio depends on the flag being absent or its own (classic loading, the preview, plain HTTP, one user), or the
 *   flag makes the engine exit at once (`--help`, `--quick-test-for-ci`).
 * - `not-a-flag`: a single-dash word, a bare `--`, or a value with no flag before it.
 * - `unknown`: this engine's `comfy/cli_args.py` does not list the flag, so its argument parser would end the engine.
 * - `conflict`: the flag shares an exclusive group with another word or with a flag the studio passes (`with`), so the parser would end the engine.
 * - `bad-value`: the flag takes other values than the words after it (none, one, a number), so the parser would end the engine.
 */
export const ENGINE_FLAG_REASONS = [
  'managed',
  'studio',
  'not-a-flag',
  'unknown',
  'conflict',
  'bad-value',
] as const;
/** Why a word of the engine flags is refused. */
export type EngineFlagReason = (typeof ENGINE_FLAG_REASONS)[number];

/** The `details` of a refused engine flag: `key` is `engine.flags` (ComfyUI's) or `llm.flags` (llama-server's), `flag` the word as given, `with` the flag it conflicts with. */
export const EngineFlagRefusalDetailsSchema = z.object({
  key: z.enum(['engine.flags', 'llm.flags']),
  reason: z.enum(ENGINE_FLAG_REASONS),
  flag: z.string(),
  with: z.string().optional(),
});
/** The `details` of a refused engine flag. */
export type EngineFlagRefusalDetails = z.infer<typeof EngineFlagRefusalDetailsSchema>;

/**
 * The `details` of an `ENGINE_UNAVAILABLE` for an engine start that failed while it had extra start flags: the words it was given,
 * since one of them may be why (a value only the engine can judge, a device it does not have). `exitCode` and the like may stand beside them.
 */
export const EngineFlagsFailedDetailsSchema = z.object({
  reason: z.literal('engine-flags'),
  flags: z.array(z.string()).min(1),
});
/** The `details` of a start that failed with extra flags. */
export type EngineFlagsFailedDetails = z.infer<typeof EngineFlagsFailedDetailsSchema>;
