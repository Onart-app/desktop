import type { ImportListItem, TurnListEntry, TurnListItem } from '@onart/contracts';

/** Whether a `turns.list` entry is a generation turn (the other kinds are a standalone note and an upload). */
export function isGenerateItem(entry: TurnListEntry): entry is TurnListItem {
  return 'turn' in entry;
}

/** Whether a `turns.list` entry is an upload of the user's own pictures (an import turn). */
export function isImportItem(entry: TurnListEntry): entry is ImportListItem {
  return !('turn' in entry) && entry.kind === 'import';
}
