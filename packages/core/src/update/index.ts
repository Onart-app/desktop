// The update module: whether a newer release of the app stands in the release repository. The feed is a port (infra reads GitHub's
// releases); the state checks at start, daily and on demand, and judges which release counts. `apps/server` wires it.
export { makeUpdateState, UPDATE_CHECK_EVERY_MS } from './application/update-state.ts';
export type { UpdateState, UpdateStateDeps } from './application/update-state.ts';
export {
  makeUpdateAct,
  UPDATE_HAND_OVER_PATIENCE_MS,
  UPDATE_WAIT_RECHECK_MS,
} from './application/update-act.ts';
export type { UpdateActDeps, UpdateActUse } from './application/update-act.ts';
export { makeUpdateGate } from './application/update-gate.ts';
export type { UpdateGate } from './application/update-gate.ts';
export type {
  FeedAnswer,
  FeedQuery,
  ReleaseFeed,
  UpdateCopies,
  UpdateInstallers,
  UpdateRecordKeeper,
  UpdateWork,
} from './application/ports.ts';
export type { FeedAsset, FeedRelease } from './domain/release.ts';
export { newerRelease, releaseOf } from './domain/newer-release.ts';
export { compareVersions, isPrerelease, parseVersion } from './domain/version.ts';
export type { Version } from './domain/version.ts';
