import { freeName } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { nameTaken } from '../../shared/lib/index.ts';

import type { Collection, CollectionId } from '@onart/contracts';

/**
 * How many collections the panel's foot draws before the rest go behind «Ще N…»: the foot never scrolls, so its height is
 * bounded by this number (the foot is then at most 4 + 1 + «Обране» + «Кошик» + «Нова колекція» rows tall).
 */
export const FOOT_COLLECTIONS = 4;

/** The first free name among the `taken` ones for a collection nobody named. */
export function newCollectionName(taken: readonly string[]): string {
  return freeName(taken, w().web.entities.collection.newName);
}

/** The foot's collections, split into the rows drawn and the ones behind «Ще N…». */
export interface FootRows {
  readonly shown: readonly Collection[];
  readonly rest: readonly Collection[];
}

/**
 * The collections of a workspace (in the order they were made) split for the foot: the first `max` are drawn; with more the rest wait
 * behind one «Ще N…» row. A collection in `keep` (the one open, the one just made, whose name is being typed) is never hidden: it takes
 * the place of the last drawn row that is not kept, and the rows stay in the made order.
 */
export function footRows(
  list: readonly Collection[],
  keep: readonly (CollectionId | null)[],
  max: number = FOOT_COLLECTIONS,
): FootRows {
  const kept = new Set(keep);
  const shown = list.slice(0, max);
  for (const wanted of list.filter((one) => kept.has(one.id))) {
    if (!shown.includes(wanted)) {
      const at = shown.findLastIndex((one) => !kept.has(one.id));
      if (at !== -1) {
        shown[at] = wanted;
      }
    }
  }
  const drawn = list.filter((one) => shown.includes(one));
  return { shown: drawn, rest: list.filter((one) => !shown.includes(one)) };
}

/** The collections of one workspace; none while it is not known. */
export function collectionsOf(
  list: readonly Collection[] | undefined,
  workspaceId: string | null,
): Collection[] {
  return workspaceId === null ? [] : (list ?? []).filter((one) => one.workspaceId === workspaceId);
}

/**
 * Whether a collection name is another's among `list` (one workspace's collections, `collectionsOf`), as the studio compares names;
 * `except` is the collection being renamed, which may keep its own name in another letter case.
 */
export function collectionNameTaken(
  list: readonly Pick<Collection, 'id' | 'name'>[],
  except: CollectionId,
): (name: string) => boolean {
  return nameTaken(list.filter((one) => one.id !== except).map((one) => one.name));
}
