// The rows for LoRA files the hub does not know: the user's own files, or ones whose repo is not in this model's list.
// A row is built from the catalog entry alone, so the list shows what is on this PC even when Hugging Face knows nothing of it.

import { LOCAL_OWNER, localRepoId } from '../../hub/index.ts';

import type { LoraRowMeta } from './facets.ts';
import type { HubRepo, LoraEntry } from '@onart/contracts';

/**
 * Which catalog entries the hub list does not show: no hub row names their repo as origin and no hub row's file is present under their
 * name (a hand-dropped copy of a hub file is that file, not a second LoRA). `rows` are the hub rows built so far.
 */
function entriesUnknownToHub(entries: readonly LoraEntry[], rows: readonly HubRepo[]): LoraEntry[] {
  const repos = new Set(rows.map((row) => row.repo.toLowerCase()));
  const names = new Set(
    rows.flatMap((row) =>
      (row.files ?? []).flatMap((file) =>
        file.state.state === 'present' ? [file.state.name.toLowerCase()] : [],
      ),
    ),
  );
  return entries.filter(
    (entry) =>
      !names.has(entry.name.toLowerCase()) &&
      (entry.origin === undefined || !repos.has(entry.origin.repo.toLowerCase())),
  );
}

/** The row of a file the hub does not know, and what the build knows besides it. */
function localRow(entry: LoraEntry, taken: Set<string>): { item: HubRepo; meta: LoraRowMeta } {
  return {
    item: {
      repo: localRepoId(entry.name, taken),
      author: LOCAL_OWNER,
      provider: 'local',
      name: entry.label,
      likes: 0,
      downloads: 0,
      createdAt: entry.modifiedAt,
      lastModified: entry.modifiedAt,
      kind: 'image',
      nsfw: false,
      fileCount: 1,
      installed: true,
      local: {
        name: entry.name,
        sizeBytes: entry.sizeBytes,
        compatibility: entry.compatibility,
        triggerWords: entry.triggerWords,
        ...(entry.baseModel === undefined ? {} : { base: entry.baseModel }),
      },
    },
    meta: {
      base: entry.baseModel ?? '',
      triggers: entry.triggerWords.length > 0,
      own: entry.origin === undefined,
    },
  };
}

/** Adds a row for each catalog entry the hub rows `items` do not show, with what the build knows of it in `meta`. */
export function appendLocalRows(
  items: HubRepo[],
  meta: Map<string, LoraRowMeta>,
  entries: readonly LoraEntry[],
): void {
  const taken = new Set(items.map((item) => item.repo.toLowerCase()));
  for (const entry of entriesUnknownToHub(entries, items)) {
    const local = localRow(entry, taken);
    items.push(local.item);
    meta.set(local.item.repo, local.meta);
  }
}
