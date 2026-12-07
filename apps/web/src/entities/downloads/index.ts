// The downloads entity: the SPA's view of the studio's one download chain across the «Моделі зображень», «LoRA» and «Асистент» catalogs:
// the list `models.downloads` with the events patched in, the run's speed and finished bytes, the downloads that ended without their file
// (failures and leftover `.part` files), and the figures the top bar draws.

export { canRetry, useDownloadRetry } from './download-retry.ts';
export { useDownloadStop } from './download-stop.ts';
export {
  cancelsOf,
  downloadFeedOf,
  downloadKey,
  isStalled,
  ownerKey,
  runningPercent,
  totalsOf,
} from './downloads-model.ts';
export type { DownloadFeed, DownloadTotals } from './downloads-model.ts';
export { modelNames } from './model-names.ts';
export { deleteQuestion, ENDED_WORDS } from './ended-words.ts';
export { useEndedActions, useEndedDownloads } from './ended.ts';
export { patchDownloads } from './patch.ts';
export { useActiveDownloads, useModelDownloads } from './queries.ts';
export { useDismissedFailures, useDownloadsRun } from './stores.ts';
