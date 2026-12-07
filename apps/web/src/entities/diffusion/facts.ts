import { w } from '../../shared/i18n/index.ts';
import { licenseCells, licenseFact, makerWord, releaseFact } from '../../shared/lib/index.ts';

import type { DiffusionEntry } from '@onart/contracts';
import type { CatalogFact } from '../../shared/ui/index.ts';

/**
 * The tags every model of the catalog has after its parameter count: the maker (slot 2), the licence word (slot 3) and the release date (slot 4,
 * its hover the full date); a model with no date leaves its column empty. A row of the index and a row of a Hugging Face repo say them the same way.
 */
export function ownerFacts(entry: DiffusionEntry): CatalogFact[] {
  const release = releaseFact(entry.date);
  return [
    {
      icon: 'developer',
      text: makerWord(entry.maker),
      hint: w().web.entities.diffusion.row.maker(makerWord(entry.maker)),
      slot: 2,
    },
    ...licenseCells(
      licenseFact(entry.license.name, entry.license.commercial, entry.license.url),
      3,
    ),
    ...(release === undefined
      ? []
      : [{ icon: 'released', text: release.text, hint: release.hint, slot: 4 } as const]),
  ];
}
