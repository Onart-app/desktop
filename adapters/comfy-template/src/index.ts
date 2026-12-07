// The template adapter package: every catalog entry as a model adapter, and its thumbnail. The server lists the
// adapters in its static registry.
import { makeTemplateAdapter } from './adapter.ts';
import { ENTRY_FILES } from './entries.ts';
import objectInfo from './fixtures/object-info.json' with { type: 'json' };
import { TemplateEntrySchema } from '@onart/contracts';

import type { ObjectInfoFixture, TemplateEntry } from '@onart/contracts';
import type { ModelAdapter } from '@onart/contracts';

// The server's test world builds made-up catalog entries from a real one (apps/server `testing/world/diffusion-entries.ts`).
export { makeTemplateAdapter };
export type { TemplateEntry };

/** Every entry, parsed with `TemplateEntrySchema` when the module loads: a broken entry fails the server's start, not a job. */
export const TEMPLATE_ENTRIES: readonly TemplateEntry[] = ENTRY_FILES.map((file) =>
  TemplateEntrySchema.parse(file.entry),
);

/** The adapter of each entry, in id order. */
export const TEMPLATE_ADAPTERS: readonly ModelAdapter[] = TEMPLATE_ENTRIES.map((entry) =>
  makeTemplateAdapter(entry),
);

/** The entry's shipped thumbnail (a WebP of at most 512 px, MIT like the templates), or `undefined` for an unknown id. */
export function templateThumb(id: string): Uint8Array | undefined {
  const index = TEMPLATE_ENTRIES.findIndex((entry) => entry.manifest.id === id);
  const thumb = ENTRY_FILES[index]?.thumb;
  if (thumb === undefined) {
    return undefined;
  }
  const binary = atob(thumb.base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/**
 * The engine's node list as captured when the entries were imported: the class list, the partner-API classes and the specs of the
 * classes the converter knows. The catalog builds its templates over it until the studio holds the live engine's own.
 */
export const TEMPLATE_OBJECT_INFO: ObjectInfoFixture = objectInfo as unknown as ObjectInfoFixture;

export { loadEngineObjectInfo } from './engine-object-info.ts';
export { GENERIC_CHECKPOINT } from './generic-checkpoint.ts';
export { KNOB_SPLICES } from './knob-splices.ts';
export { FAMILY_BASES } from './family-bases.ts';
export { TEMPLATE_OVERLAY } from './overlay.ts';

/** The engine kind every catalog entry runs on. */
export const TEMPLATE_ENGINE = 'comfy';
