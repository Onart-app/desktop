// The update entity: the studio's knowledge of a newer release of the app: its status query, the check on demand, the quiet dot and the row's view.

export {
  useNewerVersion,
  useUpdateAct,
  useUpdateCheck,
  useQueuedFrames,
  useUpdateDot,
  useUpdateInstalling,
  useUpdateStatus,
} from './queries.ts';
export { notesDoc, notesFor } from './notes-doc.ts';
export { holdsOf } from './act-holds.ts';
export { useUpdateNotice } from './use-update-notice.ts';
export type { NoticeRelease } from './use-update-notice.ts';
export { useUpdateWindow } from './update-window.ts';
export { updateView } from './update-view.ts';
export type { UpdateView } from './update-view.ts';
