// The project entity: the SPA's queries and rules for projects: the list, the trash, creating, renaming, pinning and
// scoping them, and the words a refusal or a frame count gets.

export { default as CProjectList } from './c-project-list/index.vue';
export { default as CProjectPick } from './c-project-pick/index.vue';
export { default as CProjectRow } from './c-project-row/index.vue';
export { default as CProjectRowField } from './c-project-row-field/index.vue';
export {
  projectsOf,
  useDefaultThread,
  useHasTwoAuthors,
  useRecheckOnOpen,
  useProjects,
  useTrashedFrames,
  useVoteCounts,
  useWorkspaceProjects,
} from './queries.ts';
export { usePinProject } from './pin.ts';
export { useOrderProject } from './use-order-project.ts';
export { edgeBack, edgesOf } from './project-order.ts';
export { useGenerationTarget } from './generation-target.ts';
export type { ProjectScope } from './scope.ts';
export {
  generationTarget,
  inTrash,
  openCollection,
  PROJECT_SCOPE,
  sideOf,
  provideProjectScope,
  useFromElsewhere,
  useInFavorites,
  useProjectScope,
  useScopeAnonymous,
  useScopeWorkspace,
} from './scope.ts';
export { COUNT_LIMIT } from './frame-count.ts';
export { folderMissing, projectLine } from './project-line.ts';
export { noteRevivedName } from './revived.ts';
export { useProjectNameTaken } from './name-taken.ts';
export { useRenameProject } from './rename.ts';
export { useCreateProject } from './create.ts';
export { projectDeletedKeys } from './deleted-keys.ts';
export { leaveProject } from './leave-project.ts';
export type { LeaveOptions } from './leave-project.ts';
