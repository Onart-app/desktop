// The workspace entity: the SPA's queries, remembered choice and rules for workspaces, the groups of projects above them
// the list, which one is on screen, the head menu's rows and the acts with their words; a workspace's colour and
// icon: the mark and the popover that picks them; and the anonymous session, a workspace of
// its own kind: its status, start, end and the question that ends it.

export { useWorkspaceActions } from './actions.ts';
export { default as CAnonymousEnd } from './c-anonymous-end/index.vue';
export { default as CSessionHead } from './c-session-head/index.vue';
export { default as CWorkspaceLook } from './c-workspace-look/index.vue';
export { default as CWorkspaceMenu } from './c-workspace-menu/index.vue';
export { default as CWorkspaceMark } from './c-workspace-mark/index.vue';
export { default as CWorkspaceTrigger } from './c-workspace-trigger/index.vue';
export {
  DEFAULT_DELETE_CHOICE,
  deleteConfirmLabel,
  deleteFate,
  deleteSentence,
  isEmptyWorkspace,
  gatheringName,
} from './delete-view.ts';
export type { DeleteChoice, DeleteRetry } from './delete-view.ts';
export { useWorkspaceSettings } from './look-actions.ts';
export { placeRights } from './look-place.ts';
export type { PlaceRights } from './look-place.ts';
export { useWorkspaces } from './queries.ts';
export { useWorkspaceStore } from './store.ts';
export { useAnonymousStatus, useSessionEnd } from './use-anonymous.ts';
export { useCaptureGuard } from './use-capture-guard.ts';
export { workspaceNow } from './workspace-flips.ts';
export { workspaceMark } from './look.ts';
export {
  isAnonymous,
  keepPlaces,
  normalWorkspaces,
  workspaceChoice,
  deleteFailure,
  missingFoldersNote,
  workspaceOnScreen,
} from './workspaces.ts';
