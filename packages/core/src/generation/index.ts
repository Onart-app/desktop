// The generation module: from a request to jobs, and from a job to a frame.
export {
  isRemoteAdapter,
  makeAdapterRegistry,
  procedureAdapter,
} from './application/adapter-registry.ts';
export type {
  AdapterRegistry,
  MissingFiles,
  MissingModelFile,
  SeedSource,
} from './application/ports.ts';
export { AREA_PICTURES_DAYS, makeListAreaPictures } from './application/area-pictures.ts';
export type { AreaPictures } from './application/area-pictures.ts';
export { describeModel } from './domain/model-info.ts';
export { priorityFor } from './domain/priority.ts';
export { notLoadedHint } from './application/not-loaded-hint.ts';
export { refuseMissingModelFiles } from './application/refuse-missing-files.ts';
export { makeForgetDraft, makeGetDraft, makeSetDraft } from './application/draft.ts';
export type { DraftDeps, ForgetDraft, GetDraft, SetDraft } from './application/draft.ts';
export { makeFrameSize } from './application/frame-size.ts';
export type { ResolveFrameSize } from './application/frame-size.ts';
export { makeListModels } from './application/list-models.ts';
export type { ListModels } from './application/list-models.ts';
export { makeRunJob } from './application/run-job.ts';
export { makeEngineOfJob } from './application/engine-of-job.ts';
export { forgetProjectJobs } from './application/forget-job.ts';
export { finishJob, payloadOf } from './application/finish-job.ts';
export type { FinishJobDeps } from './application/finish-job.ts';
export { makeCropFrames } from './application/crop-frames.ts';
export type { CropFrames } from './application/crop-frames.ts';
export { makeMoreFrames } from './application/more-frames.ts';
export type { MoreFrames } from './application/more-frames.ts';
export { detailOf } from './application/detail-areas.ts';
export type { ReadMaskChannel } from './application/detail-areas.ts';
export { makeSubmitGeneration } from './application/submit-generation.ts';
export type { SubmitGeneration } from './application/submit-generation.ts';
export { makeLivePreviews } from './application/live-previews.ts';
export type { LivePreviews } from './application/live-previews.ts';
export { makeJobOwnFiles, makeJobParts, makeModelParts } from './application/parts-job.ts';
export type { JobParts, ModelParts } from './application/parts-job.ts';
