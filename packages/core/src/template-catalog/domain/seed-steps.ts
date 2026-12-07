import { TemplateEntrySchema } from '@onart/contracts';

import type { TemplateEntry } from '@onart/contracts';

/**
 * The stored entry of an unchanged graph with the size facts of `from`, the shipped entry of the same id: the longest side and the
 * most pixels (`limits.maxSide`, `limits.maxPixels`, the latter dropped where `from` has none) and the long sides of the three
 * built-in profiles (Ескіз, Стандарт, Деталь); the smallest side, the grid and every other value of the profiles stay (the profiles
 * he saved are not in the manifest and are never touched). `stored` itself when the facts are the same.
 */
export function withSeedSizes(stored: TemplateEntry, from: TemplateEntry): TemplateEntry {
  const { manifest } = stored;
  const own = from.manifest;
  if (manifest.limits === undefined || own.limits === undefined) {
    return stored;
  }
  const { minSide, multipleOf } = manifest.limits;
  const { maxSide, maxPixels } = own.limits;
  const next = {
    ...manifest,
    limits: { minSide, maxSide, multipleOf, ...(maxPixels === undefined ? {} : { maxPixels }) },
    profiles: {
      ...manifest.profiles,
      sketch: { ...manifest.profiles.sketch, longSide: own.profiles.sketch.longSide },
      standard: { ...manifest.profiles.standard, longSide: own.profiles.standard.longSide },
      detail: { ...manifest.profiles.detail, longSide: own.profiles.detail.longSide },
    },
  };
  return JSON.stringify(next) === JSON.stringify(manifest)
    ? stored
    : TemplateEntrySchema.parse({ ...stored, manifest: next });
}

/**
 * The stored entry of an unchanged graph with the step facts of `from`, the shipped entry of the same id: the steps range, the default
 * steps, the `distilled` fact and the steps of the three built-in profiles (each profile keeps its other values), so a stored entry
 * draws by the one rule of `builtInProfileSteps` too. The graph, hash, version and files stay, as in `withLoraBlock`; `stored` itself
 * when the facts are the same.
 */
export function withSeedSteps(stored: TemplateEntry, from: TemplateEntry): TemplateEntry {
  const { manifest } = stored;
  const own = from.manifest;
  const { sketch, standard, detail } = manifest.profiles;
  const catalogRest = Object.fromEntries(
    Object.entries(manifest.catalog ?? {}).filter(([key]) => key !== 'distilled'),
  );
  const distilled = own.catalog?.distilled;
  const next = {
    ...manifest,
    defaults: { ...manifest.defaults, steps: own.defaults.steps },
    profiles: {
      ...manifest.profiles,
      sketch: { ...sketch, steps: own.profiles.sketch.steps },
      standard: { ...standard, steps: own.profiles.standard.steps },
      detail: { ...detail, steps: own.profiles.detail.steps },
    },
    ...(manifest.advanced === undefined || own.advanced?.steps === undefined
      ? {}
      : { advanced: { ...manifest.advanced, steps: own.advanced.steps } }),
    ...(manifest.catalog === undefined
      ? {}
      : { catalog: { ...catalogRest, ...(distilled === undefined ? {} : { distilled }) } }),
  };
  return JSON.stringify(next) === JSON.stringify(manifest)
    ? stored
    : TemplateEntrySchema.parse({ ...stored, manifest: next });
}
