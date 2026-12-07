// The model-files entity: the SPA's view of a target's model files: their keys, roles and variants, the download store
// and the words that name and count them.

export { useModelDownloadsStore } from './download-store.ts';
export { refusalOf } from './failures.ts';
export {
  missingFilesText,
  onlyLocalFiles,
  missingModelFiles,
  useMissingFilesToast,
  useMissingLabel,
} from './missing-files.ts';
export { hasOwnWeights } from './own-weights.ts';
export {
  FILE_STATE_WORDS,
  groupWords,
  modelFilesView,
  NEXT_TASK,
  roleKey,
  targetName,
} from './model-files-view.ts';
export type { FileRow, RoleGroup } from './model-files-view.ts';
export { starterCaption, starterNote, starterProgress } from './starter-progress.ts';
export { useModelFiles, useModelFilesOf } from './queries.ts';
