import { z } from 'zod';

import { CfgSchema, ProfileNameSchema } from './manifest.ts';

/**
 * What core settled for a job (its `ResolvedJob`): the profile, the pixel size, the steps, the strength of the
 * prompt and the LoRAs, after the request, the manifest and the profile were merged. A pending tile draws its shape and says
 * its hint from this, so the SPA never works the parameters out a second time.
 */
export const JobSettledSchema = z.object({
  profile: ProfileNameSchema,
  width: z.int().positive(),
  height: z.int().positive(),
  steps: z.int().positive(),
  cfg: CfgSchema,
  loras: z.array(z.object({ name: z.string().min(1), strength: z.number() })),
});
/** What core settled for a job. */
export type JobSettled = z.infer<typeof JobSettledSchema>;
