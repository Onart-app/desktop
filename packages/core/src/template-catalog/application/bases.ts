import { HfRepoIdSchema } from '@onart/contracts';

import { baseOf, familiesOf } from '../domain/bases.ts';

import type { IndexEntry } from '../domain/index-entry.ts';
import type { FamilySearch } from './ports.ts';

/** What the base models of a template are told from. */
export interface BaseDeps {
  readonly search: FamilySearch;
  /** The answers to correct, by template name or family name (the template's wins): the repos that stand for the family, none (an empty list) when it has no base to name. */
  readonly corrections: Readonly<Record<string, readonly string[]>>;
}

/**
 * The Hugging Face repos whose LoRAs a template's model takes, told from the family names of its index row: a
 * correction table first (by the template's name, then its families), then the base an earlier build stored, then a search by each family name in turn. `undefined` when nothing
 * answers, so the model takes LoRAs from the folder only. Rejects when Hugging Face does not answer (the caller stores nothing then).
 */
export async function baseModelsOf(
  deps: BaseDeps,
  row: Pick<IndexEntry, 'name' | 'models'>,
  stored?: readonly string[],
): Promise<string[] | undefined> {
  const families = familiesOf(row.models);
  const corrected = [row.name, ...families].find((name) => deps.corrections[name] !== undefined);
  if (corrected !== undefined) {
    const ids = (deps.corrections[corrected] ?? []).filter(
      (id) => HfRepoIdSchema.safeParse(id).success,
    );
    return ids.length === 0 ? undefined : [...ids];
  }
  if (stored !== undefined && stored.length > 0) {
    return [...stored];
  }
  for (const family of families) {
    const id = baseOf(family, await deps.search(family));
    if (id !== undefined && HfRepoIdSchema.safeParse(id).success) {
      return [id];
    }
  }
  return undefined;
}
