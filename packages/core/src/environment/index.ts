// The environment module: install, sync and cancel of the engine environment as one state
// machine over ports.
export { grownBytes } from './domain/environment-status.ts';
export { findReusableBuilds } from './application/adopt-build.ts';
export type { AdoptionSources } from './application/adopt-build.ts';
export type { BuildTrash } from './application/ports.ts';
export { makeManageEnvironment } from './application/manage-environment.ts';
export type { FollowOutcome, ManageEnvironment } from './application/manage-environment.ts';
export type { InstallOutcome, InstallRun } from './application/ports.ts';
export { makeRemoveBuild } from './application/remove-build.ts';
export { sweepOldBuilds } from './application/sweep-old-builds.ts';
export type { BuildSweepReport, SweptBuild } from './application/sweep-old-builds.ts';
export type {
  BuildLeft,
  BuildRemover,
  RemoveBuild,
  RemoveBuildDeps,
} from './application/remove-build.ts';
