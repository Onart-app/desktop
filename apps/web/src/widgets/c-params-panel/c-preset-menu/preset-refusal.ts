import { PresetUpdateRefusalSchema } from '@onart/contracts';

import { refusalData } from '../../../shared/lib/index.ts';

import type { PresetId, PresetUpdateRefusal } from '@onart/contracts';

/** The typed `details` of a refused `presets.update`, read from the refusal's `data`; null for any other failure. */
function updateRefusal(error: unknown): PresetUpdateRefusal | null {
  const parsed = PresetUpdateRefusalSchema.safeParse(refusalData(error));
  return parsed.success ? parsed.data : null;
}

/**
 * The preset that already holds the text `presets.update` was asked to write, read from the refusal's
 * typed `data` (the studio's `CONFLICT` `details { reason: 'duplicate', id }`); null for any other failure, so the studio's
 * own words are never shown for it.
 */
export function duplicateHolder(error: unknown): PresetId | null {
  const refusal = updateRefusal(error);
  return refusal?.reason === 'duplicate' ? refusal.id : null;
}

/** Whether `presets.update` was refused because the preset is a built-in negative, which keeps its text (`details { reason: 'builtin' }`). */
export function isBuiltinRefusal(error: unknown): boolean {
  return updateRefusal(error)?.reason === 'builtin';
}
