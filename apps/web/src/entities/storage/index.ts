// The storage entity: what takes the user's disk (`storage.usage`), its pure views (the head, the rows of a filter, what can be freed, what the downloads leave), the rows ticked
// for deletion, the emptying of the trashes and the bar by kind that the section and the top bar's disk window both draw.

export { useStorageUsage } from './queries.ts';
export { useDiskSelection } from './disk-selection.ts';
export { useEmptyTrash } from './use-empty-trash.ts';
export {
  afterDownloads,
  filtersOf,
  freeableOf,
  freeLine,
  headOf,
  isTickable,
  KIND_ICONS,
  kindName,
  largestOf,
  lockWord,
  oldBytesOf,
  oldestTrash,
  oldRowsOf,
  placeName,
  readOnlyOf,
  rowsOf,
  shareOf,
  sumBytes,
  tickedOf,
} from './storage-view.ts';
export type { DiskFilter, DiskHead, Freeable, ReadOnlyGroup } from './storage-view.ts';
export { default as CEmptyTrashAsk } from './c-empty-trash-ask/index.vue';
export { default as CStorageBar } from './c-storage-bar/index.vue';
export { default as CDriveBar } from './c-drive-bar/index.vue';
