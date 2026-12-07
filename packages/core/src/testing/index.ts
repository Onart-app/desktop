// In-memory fakes of every core port, gathered from each module's testing/index.ts.
export {
  HARDWARE_CLASSES,
  fakeHardwareProbe,
  installedTorchOn,
  makeFakeGpu,
  makeFakeMemory,
  makeFixedClock,
  makeIdleStatusSources,
  makeManualTimers,
  makeSequentialIds,
  sha256OfText,
} from '../system/testing/index.ts';
export type { HardwareClass } from '../system/testing/index.ts';
export {
  makeFakeMcp,
  makeMemoryAgentCalls,
  makeMemoryUserPath,
  makeSteppedTime as makeAgentSteppedTime,
} from '../agent/testing/index.ts';
export type { FakeMcpRun, FakeMcpStep } from '../agent/testing/index.ts';
export { makeFakeNetworkProbe, makeMemoryNetworkRecords } from '../network/testing/index.ts';
export { makeFakeMaterialSource } from '../material-icons/testing/index.ts';
export type { FakeMaterialSource } from '../material-icons/testing/index.ts';
export type { FakeNetworkProbe } from '../network/testing/index.ts';
export {
  makeFakeFolderMeter,
  makeMemoryFolderDisk,
  makeMemoryMoveJournal,
} from '../folders/testing/index.ts';
export { makeFakeDiskWalker, makeFakeDriveProbe } from '../storage/testing/index.ts';
export { makeMemoryBoard } from '../board/testing/index.ts';
export { makeFakeFeedRelease } from '../update/testing/index.ts';
export {
  makeFakeEngineProbe,
  makeFakeEngineProcess,
  makeFakeEngine,
  makeMemoryEngineRecords,
} from '../engines/testing/index.ts';
export type { FakeEngine, FakeStartScript } from '../engines/testing/index.ts';
export { instantSleep, makeFakeProcessInfo } from '../processes/testing/index.ts';
export {
  FAKE_SOURCES,
  makeFakeAdapter,
  makeFakeRemoteAdapter,
  makeMemoryAreaPictures,
  makeScriptedSeeds,
} from '../generation/testing/index.ts';
export {
  fakeImageBytes,
  makeMemoryAssets,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeMemoryKeepJournal,
  makeMemoryTranscoder,
  FAKE_TRASH_PLACES,
} from '../frames/testing/index.ts';
export type { FakeImageOptions } from '../frames/testing/index.ts';
export { makeMemoryJobs } from '../queue/testing/index.ts';
export { eventsOfType, makeMemoryEventBus } from '../events/testing/index.ts';
export {
  MEMORY_PLACE,
  makeMemoryActivity,
  makeMemoryGalleryFiles,
  makeMemoryGalleryQueue,
  makeMemoryGalleryStore,
  makeMemoryProjects,
  makeMemorySessionDatabase,
  makeMemorySessionFolders,
  makeMemorySessionKey,
  makeMemorySessionTraces,
  makeMemoryWorkspaces,
  MEMORY_MAIN_NAME,
} from '../projects/testing/index.ts';
export { makeMemoryThreads, makeMemoryTurns } from '../threads/testing/index.ts';
export {
  FAKE_LORAS,
  emptyHeader,
  flux2LikeHeader,
  indexRange,
  krea2LikeHeader,
  loraPair,
  makeMemoryLoraFiles,
  makeMemoryLoraHashCache,
  makeMemoryLoraOrigins,
  makeMemoryLoraTriggers,
  makeRecordingFolderOpener,
  qwenLikeHeader,
  safetensorsHeader,
} from '../loras/testing/index.ts';
export { makeMemoryPresets, makeMemoryProfiles } from '../library/testing/index.ts';
export {
  makeFakeRecycler,
  makeMemoryModelFiles,
  makeMemoryPartFiles,
  makeMemorySplitSetFiles,
} from '../models/testing/index.ts';
export {
  FITTING_HEADER,
  HUB_BASE,
  HUB_MODEL,
  HUB_ROOT,
  OTHER_HEADER,
  makeHubWorld,
} from './lora-hub-world.ts';
export { detailedRepo } from '../lora-hub/testing/index.ts';
export { fakeSha, hubError } from '../hub/testing/index.ts';
export { makeDiffusionHubWorld } from './diffusion-hub-world.ts';
export type { CatalogSpec } from '../diffusion-hub/testing/index.ts';
export { makeLlmHubWorld } from './llm-hub-world.ts';
export { ggufBytes } from '../llm-runtime/testing/index.ts';

/**
 * Lets a chain over fakes that answer at once finish: a fixed count of event-loop turns, never milliseconds. What it waited
 * for is the assertion after it, which fails when the chain did not get there.
 */
export const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

/** The value itself, or an error when there is none: for a test that knows a lookup finds something. */
export const must = <T>(value: T | undefined): T => {
  if (value === undefined) {
    throw new Error('expected a value, found none');
  }
  return value;
};
