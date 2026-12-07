import { flattenDoc } from '../../hub/index.ts';
import { findLoraName } from '../../loras/index.ts';
import { loraUsageNotes } from '../domain/usage.ts';

import type { LoraHubCache } from './ports.ts';
import type { LoraBrief, LoraBriefSource } from '../../prompts/index.ts';
import type { LoraCatalog, LoraOriginStore } from '../../loras/index.ts';
import type { LoraEntry, LoraUse, Manifest } from '@onart/contracts';

/** What `makeLoraBriefs` needs. */
export interface LoraBriefsDeps {
  /** The installed files: their effective trigger words, labels and (for a hand-dropped file) header notes. */
  catalog: Pick<LoraCatalog, 'list' | 'notes'>;
  manifests: (model: string) => Manifest | undefined;
  /** The README kept beside each downloaded file's origin. */
  origins: Pick<LoraOriginStore, 'card'>;
  /** The hub's JSON cache, read only: the README of an origin made before the card was kept. */
  cache: Pick<LoraHubCache, 'repo'>;
}

/** The README text of a downloaded file: the card kept beside its origin, else the hub cache's README of its repo. */
export const readmeOf = async (
  { origins, cache }: Pick<LoraBriefsDeps, 'origins' | 'cache'>,
  entry: LoraEntry,
): Promise<string | undefined> => {
  const kept = entry.sha256 === null ? undefined : origins.card(entry.sha256)?.readme;
  if (kept !== undefined && kept !== '') {
    return kept;
  }
  return entry.origin === undefined
    ? undefined
    : flattenDoc((await cache.repo(entry.origin.repo))?.data.readme?.doc ?? []);
};

/**
 * The brief of one installed file, or `undefined` when it has neither trigger words nor notes. Trigger words whose
 * source is `examples` (a guess over the widget prompts) are left out: a guessed phrase forced into every answer would
 * hijack the subject.
 */
const briefOf = async (deps: LoraBriefsDeps, entry: LoraEntry): Promise<LoraBrief | undefined> => {
  const readme = await readmeOf(deps, entry);
  const notes =
    (readme === undefined ? undefined : loraUsageNotes(readme)) ??
    (await deps.catalog.notes(entry.name));
  // words guessed from widget examples are no trigger the user chose: they neither reach the block nor the guard
  const triggerWords = entry.triggerSource === 'examples' ? [] : entry.triggerWords;
  return triggerWords.length === 0 && notes === undefined
    ? undefined
    : {
        label: entry.label,
        triggerWords,
        ...(notes === undefined ? {} : { notes }),
      };
};

/** The catalog files the draft's LoRAs name, in the draft's order: each once, none at strength 0, none unknown. */
const named = (entries: readonly LoraEntry[], uses: readonly LoraUse[]): LoraEntry[] => {
  const names = entries.map((entry) => entry.name);
  const found = uses
    .filter((use) => use.strength !== 0)
    .map((use) => entries.find((entry) => entry.name === findLoraName(names, use.name)));
  return found.filter(
    (entry, at): entry is LoraEntry => entry !== undefined && found.indexOf(entry) === at,
  );
};

/**
 * Builds the {@link LoraBriefSource} of the prompt helper: for the LoRAs of a draft, the
 * label, the effective trigger words and the usage notes of the card (the kept README, else the hub cache's, else the
 * file's own header text for a hand-dropped file). Names are matched as the catalog matches them; unknown names, the
 * same file twice, strength 0 and a LoRA with neither triggers nor notes are skipped silently, and so is everything for
 * a model without LoRA support, so a file that vanished never fails the helper.
 */
export const makeLoraBriefs =
  (deps: LoraBriefsDeps): LoraBriefSource =>
  async (model, uses) => {
    const manifest = deps.manifests(model);
    if (manifest?.loras === undefined) {
      return [];
    }
    const entries = named(await deps.catalog.list(manifest), uses);
    const briefs = await Promise.all(entries.map((entry) => briefOf(deps, entry)));
    return briefs.filter((brief) => brief !== undefined);
  };
