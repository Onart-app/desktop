import { z } from 'zod';

/**
 * The extra start flags row of «Локальний рушій»: `flags` are the words ComfyUI is started with besides the studio's own (a flag and
 * the values after it). `pending`: the engine runs on other flags (it holds models, so it was not restarted); `dropped`: stored words
 * the installed engine's parser would stop on, left out of its start. `local` is the first run's switch «Локальна генерація»: on unless the
 * file says off; off, no ComfyUI is offered or downloaded and `environment.install` refuses `local-off`; an installed engine is never
 * touched by it. Only `flags` and `local` are written.
 */
export const EngineSettingsSchema = z.strictObject({
  flags: z.array(z.string()),
  pending: z.boolean(),
  dropped: z.array(z.string()),
  local: z.boolean(),
});
/** The extra start flags row. */
export type EngineSettings = z.infer<typeof EngineSettingsSchema>;

/**
 * A change of the engine section: the extra start flags (the whole list replaces the stored one, `[]` forgets it; a word the studio refuses
 * is `INVALID_INPUT` with `details` {@link EngineFlagRefusalDetailsSchema}; nothing is written) and the switch `local` (`true` is the
 * default and forgets the key). Only this PC writes either.
 */
export const EngineSettingsPatchSchema = z.strictObject({
  flags: z.array(z.string().trim().min(1)).optional(),
  local: z.boolean().optional(),
});
/** A change of the engine section. */
export type EngineSettingsPatch = z.input<typeof EngineSettingsPatchSchema>;
