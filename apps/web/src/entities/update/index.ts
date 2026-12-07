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
export { useUpdateNotice } from './use-update-notice.ts';
export { useUpdateRowAsk } from './update-row-ask.ts';
export { updateView } from './update-view.ts';
export type { UpdateView } from './update-view.ts';
