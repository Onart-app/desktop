import { z } from 'zod';

import { ModelIdSchema } from './manifest.ts';
import { ModelVariantIdSchema } from './manifest-sources.ts';
import { ModelParamsPatchSchema, ModelParamsSchema } from './model-params.ts';

/**
 * Which file each model loads, as configured: `variants` maps a model id to its roles and each
 * role to a variant id of the manifest. Only departures from the manifest's `default` are stored; a model or role
 * with no entry loads the default, and an entry the manifest no longer lists (a stale id) acts as the default too.
 * The choice is resolved when a job is submitted, so a queued job keeps the variant it was submitted with.
 */
export const ModelsSettingsSchema = z.strictObject({
  variants: z.record(ModelIdSchema, z.record(z.string().min(1), ModelVariantIdSchema)),
  /**
   * The user's departures from each model's recommended parameters (key `models.params`): a model with no entry
   * runs the manifest's values. Optional so an older studio still parses; the server fills it in.
   */
  params: z.record(ModelIdSchema, ModelParamsSchema).optional(),
  /**
   * The family the user chose for a model file of his own (key `models.families`): the local model's id → the id of the entry
   * it runs on, or `generic` for the generic checkpoint graph. A choice naming a file or an entry that is gone reads as none.
   */
  families: z.record(ModelIdSchema, ModelIdSchema).optional(),
});
/** Which file each model loads. */
export type ModelsSettings = z.infer<typeof ModelsSettingsSchema>;

/**
 * A change of the `models` section: `variants` carries the models to change and is merged per model and per role,
 * so a call for one role keeps the other roles and models. Naming a role's default removes its entry (and a model
 * left with none), so the stored settings hold only departures. A role set to `null` clears the explicit choice (any model):
 * a catalog model's role goes back to the studio's fit pick, a hand model's to its default. A model, role or variant the
 * registry does not have is refused (`INVALID_INPUT`, `details { key: 'models.variants', model, role, variant }`).
 */
export const ModelsSettingsPatchSchema = z.strictObject({
  variants: z
    .record(ModelIdSchema, z.record(z.string().min(1), ModelVariantIdSchema.nullable()))
    .optional(),
  /**
   * Parameter departures per model: merged per model and field, a value set to `null` — or equal to the manifest's
   * recommendation — is removed, a model set to `null` (or left empty) leaves the table. A value the model does not accept is refused
   * (`INVALID_INPUT`, `details { key: 'models.params', model, field }`, see `ModelParamsRefusal`).
   */
  params: z.record(ModelIdSchema, ModelParamsPatchSchema.nullable()).optional(),
  /** The family of a model file of his own, per local model id: merged per model, `null` removes the choice. */
  families: z.record(ModelIdSchema, ModelIdSchema.nullable()).optional(),
});
/** A change of the `models` section. */
export type ModelsSettingsPatch = z.input<typeof ModelsSettingsPatchSchema>;
