import { kindName, lockWord, placeName } from '../../entities/storage/index.ts';
import { w } from '../../shared/i18n/index.ts';

import type { StorageItem, StoragePlace } from '@onart/contracts';

/** How a row of the list behaves: a tick (he can delete it), the trash (a press asks to empty it) or a lock (nothing to press). */
export type RowState = 'tick' | 'trash' | 'locked';

/** The state of a row on this device: a tick only on the PC (a delete is the PC's own), else the lock or the trash. */
export function stateOf(item: StorageItem, pc: boolean): RowState {
  if (item.lock === 'trash') {
    return pc ? 'trash' : 'locked';
  }
  return item.free !== undefined && pc ? 'tick' : 'locked';
}

/** The name of a row: the files no catalog knows are «Інші файли», a cache place is named in words, anything else is as the count named it. */
export const labelOf = (item: StorageItem): string =>
  item.lock === 'no-owner'
    ? w().web.widgets.cSettingsDisk.otherFiles
    : placeName(item.kind, item.label);

/** The keys of the places whose walk is not done: their rows say «рахується». */
export const countingPlaces = (places: readonly StoragePlace[]): ReadonlySet<string> =>
  new Set(places.filter((place) => place.state === 'counting').map((place) => place.key));

/**
 * A row's second line: «kind · drive · folder» and then what matters: a collection's frames, why it has no tick, that it is still counting.
 * The folder is left out where it is the row's own name (a cache place's name stands once).
 */
export function lineOf(item: StorageItem, counting: ReadonlySet<string>): string {
  const words = w().web.widgets.cSettingsDisk;
  const folder = placeName(item.kind, item.folder);
  return [
    kindName(item.kind),
    item.drive === '' ? undefined : item.drive,
    folder === labelOf(item) ? undefined : folder,
    item.kind === 'project' && item.items !== undefined ? words.frames(item.items) : undefined,
    item.lock !== undefined && item.lock !== 'trash' ? lockWord(item.lock) : undefined,
    counting.has(item.place) ? w().web.entities.storage.countingRow : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(' · ');
}

/** A long name cut in the middle: the start gives way, the last characters stay (a file's end tells it apart). */
export function splitName(name: string): { head: string; tail: string } {
  const KEEP = 10;
  return name.length > KEEP * 2
    ? { head: name.slice(0, -KEEP), tail: name.slice(-KEEP) }
    : { head: name, tail: '' };
}
