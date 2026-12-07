// The projects module: where frames go, the sandbox, add and list.
export { makeAddProject } from './application/add-project.ts';
export type { AddProject } from './application/add-project.ts';
export { makeEnsureCollection } from './application/ensure-collection.ts';
export type { EnsureCollection } from './application/ensure-collection.ts';
export { makeEnsureSandboxProject } from './application/ensure-sandbox-project.ts';
export { makeDeleteProject } from './application/delete-project.ts';
export type { DeleteProject, DeleteProjectDeps } from './application/delete-project.ts';
export {
  makeProjectDelete,
  makeTrashProject,
  makeUndeleteProject,
} from './application/trash-project.ts';
export type {
  TrashProjectDeps,
  UndeleteProject,
  UndeleteProjectDeps,
} from './application/trash-project.ts';
export { projectNotFound, requireProject } from './application/require-project.ts';
export { requireWorkspace } from './application/require-workspace.ts';
export { makeListProjects } from './application/list-projects.ts';
export { orderProjects } from './domain/project-order.ts';
export { makeFolderCheck, makeFolderGone } from './application/folder-check.ts';
export type { FolderCheck, FolderGone, FolderProbe } from './application/folder-check.ts';
export { makeRenameProject } from './application/rename-project.ts';
export type { RenameProject } from './application/rename-project.ts';
export type { ListProjects } from './application/list-projects.ts';
export { makeProjectContents } from './application/project-contents.ts';
export type { ProjectContentsOf } from './application/project-contents.ts';
export { makeOrderProject } from './application/order-project.ts';
export type { OrderProject } from './application/order-project.ts';
export { makePinProject } from './application/pin-project.ts';
export type { PinProject } from './application/pin-project.ts';
export type {
  ProjectActivity,
  ProjectRepository,
  SessionDatabase,
  SessionFolders,
  SessionKey,
  SessionTraces,
  WorkspaceRepository,
} from './application/ports.ts';
export {
  defaultWorkspaceOf,
  makeAddWorkspace,
  makeListWorkspaces,
  makeMoveProject,
  makeOrderWorkspace,
  makeRemoveWorkspace,
  makeRenameWorkspace,
  makeSetWorkspaceLook,
} from './application/workspaces.ts';
export type {
  AddWorkspace,
  AddWorkspaceDeps,
  ListWorkspaces,
  MoveProject,
  OrderWorkspace,
  RenameWorkspace,
  SetWorkspaceLook,
} from './application/workspaces.ts';
export {
  freeWorkspaceFolder,
  makeEnsureWorkspaceFolders,
  makeSetWorkspaceStorage,
  projectsWithTombstones,
} from './application/workspace-storage.ts';
export type { SetWorkspaceStorage } from './application/workspace-storage.ts';
export { makeDeleteWorkspace } from './application/delete-workspace.ts';
export type { DeleteWorkspace } from './application/delete-workspace.ts';
export { makeWorkspaceContents } from './application/workspace-contents.ts';
export type { WorkspaceContentsOf } from './application/workspace-contents.ts';
export {
  ANONYMOUS_FOLDER,
  GALLERY_FOLDER,
  REFS_FOLDER,
  SANDBOX_SLUG,
  tombstoneSlug,
  TRASH_FOLDER,
} from './domain/project.ts';
export { makeAnonymousSession, refuseStopInSession } from './application/anonymous-session.ts';
export type { AnonymousSessions } from './application/anonymous-session.ts';
export { anonymousWorkspaceIds } from './domain/workspace.ts';
export { makeOutputRootJudge } from './domain/output-root-policy.ts';
export type {
  FolderRefusal,
  OutputRootJudge,
  OutputRootPolicy,
} from './domain/output-root-policy.ts';
export { clearCopied } from './application/clear-copied.ts';
export type { ClearOptions } from './application/clear-copied.ts';
export { changedBetween, copyItemOf, ensureRoom } from './application/copy-items.ts';
export type { CopyItem } from './application/copy-items.ts';
export { makeMoveGallery, PROGRESS_GAP_MS } from './application/move-gallery.ts';
export { refusedFolder } from './domain/output-root-policy.ts';
export { makeRelocateProject } from './application/relocate-project.ts';
export type { RelocateProject } from './application/relocate-project.ts';
export type { MoveGallery } from './application/move-gallery.ts';
export type {
  CheckOptions,
  CopyOptions,
  FileMatch,
  GalleryEntry,
  GalleryFiles,
  GalleryQueue,
  GalleryStore,
  SidecarFiles,
  StudioMeta,
} from './application/ports.ts';
export {
  isWithinFolder,
  joinPath,
  makeGalleryRebase,
  rebaseFrameDocument,
  rebaseJsonPaths,
} from './domain/gallery-paths.ts';
export type { GalleryRebase } from './domain/gallery-paths.ts';
