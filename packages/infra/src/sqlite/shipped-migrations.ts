/**
 * The names of every migration the studio ships, in order: the one list the tests that expect the whole set (or its tail) read. A new
 * migration adds one line here and nowhere else; `open-database.test.ts` checks it against `migrations/`.
 */
export const SHIPPED_MIGRATIONS: readonly string[] = [
  '001-studio-meta',
  '002-projects-threads-events',
  '003-turns-frames-assets-jobs',
  '004-job-postprocess',
  '005-lora-trigger-words',
  '006-frame-stars-journal',
  '007-library',
  '008-comments-notes',
  '009-lora-origins',
  '010-llm-origins',
  '011-lora-origin-card',
  '012-project-pins',
  '013-agent-calls',
  '014-journal-purge',
  '015-frame-votes',
  '016-workspaces',
  '017-frame-favorites',
  '018-own-order',
  '019-project-tombstones',
  '020-workspace-look',
  '021-workspace-storage',
  '022-frame-cards',
  '023-frame-trashed-at',
  '024-project-soft-tombstone',
  '025-project-presets',
  '026-collections',
  '027-helper-origins',
  '028-asset-moving',
  '029-board',
  '030-workspace-order',
  '031-spend-ledger',
  '032-helper-origins-restorer',
  '033-helper-origins-folder',
  '034-author-user',
  '035-spend-kind',
  '036-model-origins',
];

/** The shipped migrations from `first` on (itself included): what a database that has everything before it applies on opening. */
export function shippedFrom(first: string): string[] {
  const at = SHIPPED_MIGRATIONS.indexOf(first);
  if (at < 0) {
    throw new Error(`No shipped migration ${first}`);
  }
  return SHIPPED_MIGRATIONS.slice(at);
}
