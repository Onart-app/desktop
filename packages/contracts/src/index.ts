// The shared language of the studio: Zod schemas, the oRPC contract, adapter API types. The package's
// API for server, CLI, adapters and SPA; .fallowrc.jsonc exempts it from the entry-exports check.
// Exports of the files that index.ts does not re-export stay checked.
export {
  DeviceSchema,
  type BuildOptions,
  type Device,
  type ModelAdapter,
  type RunPlacement,
} from './adapter.ts';
export { ADAPTER_ISSUE_CODES, AdapterIssueSchema, checkAdapter } from './adapter-contract.ts';
export type { AdapterCheckOptions, AdapterIssue } from './adapter-contract.ts';
// Everything adapter-object-info.ts exports is part of the contract (the object_info check every ComfyUI adapter runs): one line.
export * from './adapter-object-info.ts';
export * from './agent.ts';
// Everything device-password.ts exports is part of the contract (the password for other devices, the unlock call's shapes): one line.
export * from './device-password.ts';
export * from './asset.ts';
export * from './picture-sniff.ts';
export { AppError } from './app-error.ts';
export { canonicalJson } from './canonical-json.ts';
export { dataKeyOfPath } from './data-key.ts';
export { isRecord } from './is-record.ts';
export { parseStored, readStored } from './stored.ts';
export type { StoredParse } from './stored.ts';
export type { AppErrorOptions } from './app-error.ts';
export {
  apiContract,
  CancelResultSchema,
  FRAME_QUERY_MAX,
  FramesListInputSchema,
  QueueClearResultSchema,
  SubmitResultSchema,
  SubmitWaitingForSchema,
} from './api.ts';
export type { ApiContract, CancelResult, QueueClearResult, SubmitResult } from './api.ts';
export * from './constants.ts';
export * from './install-folders.ts';
export * from './onart-root.ts';
export * from './process-identity.ts';
export {
  DEV_APP_ID,
  DEV_PRODUCT_NAME,
  PRODUCT_APP_ID,
  PRODUCT_DONATE_URL,
  PRODUCT_NAME,
  PRODUCT_REPO_URL,
} from './product.ts';
export {
  CLI_ERROR_CODES,
  ENGINE_FAILURE_KINDS,
  EngineFailedDetailsSchema,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  ErrorCodeSchema,
  ErrorDetailsSchema,
  ErrorPayloadSchema,
  EXIT_CODES,
  exitCodeForError,
  PAUSED_REASON,
} from './errors.ts';
export type {
  CliErrorCode,
  EngineFailedDetails,
  ErrorCode,
  ErrorPayload,
  ExitCode,
} from './errors.ts';
export { DOOR_REFUSAL, type DoorRefusalReason } from './door-refusal.ts';
export * from './environment.ts';
export { keepsOffSystemDrive } from './system-drive.ts';
export { EVENT_TYPES, StreamResetSchema, StudioEventSchema } from './event.ts';
export * from './gallery.ts';
export type { EventType, StreamReset, StudioEvent } from './event.ts';
export * from './engine-flag-refusal.ts';
export * from './engine-settings.ts';
export * from './app-settings.ts';
export * from './models-settings.ts';
export * from './path-refusal.ts';
export * from './frame.ts';
export { FrameSizeInputSchema, FrameSizeSchema } from './frame-size.ts';
export type { FrameSize, FrameSizeInput } from './frame-size.ts';
// `collections.*`: every export of this file is public.
export * from './collection.ts';
// `draft.*`: the panel's draft of a workspace; every export of this file is public.
export * from './draft.ts';
// `ui.*`: an agent acts in the open window; every export of this file is public.
export * from './ui.ts';
export {
  AssetIdSchema,
  CollectionIdSchema,
  FrameIdSchema,
  ID_ALPHABET,
  ID_PREFIXES,
  ID_RANDOM_LENGTH,
  JobIdSchema,
  LlmTaskIdSchema,
  NoteIdSchema,
  PresetIdSchema,
  ProfileIdSchema,
  ProjectIdSchema,
  Sha256Schema,
  SLUG_MAX,
  SlugSchema,
  ThreadIdSchema,
  TimestampSchema,
  TurnIdSchema,
} from './ids.ts';
export type {
  AssetId,
  CollectionId,
  FrameId,
  JobId,
  LlmTaskId,
  NoteId,
  PresetId,
  ProfileId,
  ProjectId,
  ThreadId,
  TurnId,
} from './ids.ts';
export {
  LIBRARY_KINDS,
  LibraryChangeSchema,
  PRESET_KINDS,
  PRESET_NAME_MAX,
  PRESET_TEXT_MAX,
  textKey,
  PresetKindSchema,
  PresetRenameInputSchema,
  PresetReorderInputSchema,
  PresetSaveInputSchema,
  PresetSaveResultSchema,
  PresetSchema,
  PresetsListInputSchema,
  PresetUpdateInputSchema,
  BUILTIN_NEGATIVES,
  changedBuiltinNegatives,
  PresetRestoreResultSchema,
  PresetUpdateRefusalSchema,
  PROFILE_NAME_MAX,
  mergeProfileValues,
  profileCopyName,
  ProfileRenameInputSchema,
  ProfileSaveInputSchema,
  ProfilesListInputSchema,
  ProfileUpdateInputSchema,
  ProfileValuesSchema,
  SavedProfileSchema,
} from './library.ts';
export type {
  LibraryChange,
  Preset,
  PresetKind,
  PresetRenameInput,
  PresetReorderInput,
  PresetSaveInput,
  PresetsListInput,
  PresetSaveResult,
  PresetUpdateInput,
  BuiltinNegative,
  PresetRestoreResult,
  PresetUpdateRefusal,
  ProfileRenameInput,
  ProfileSaveInput,
  ProfileUpdateInput,
  ProfileValuesPatch,
  ProfileValues,
  SavedProfile,
} from './library.ts';
// Everything job.ts exports is part of the contract (jobs, the queue status and one side's work in it): one line.
export * from './job.ts';
// Everything skip.ts exports is part of the contract (the refusals and the answer of `jobs.skip`): one line.
export * from './skip.ts';
// Everything held-loaders.ts exports is part of the contract (the loader classes Onart holds and the refusal rule): one line.
export * from './held-loaders.ts';
// Everything session-graph.ts exports is part of the contract (the session variant of a job's graph): one line.
export * from './session-graph.ts';
// Everything memory.ts exports is part of the contract (the model memory's shapes, the three acts and the busy rule): one line.
export * from './memory.ts';
export * from './memory-settings.ts';
export { mergeMemoryParts } from './memory-rows.ts';
export { normalizeLoraKey } from './lora-keys.ts';
export { splitTriggerWords } from './lora-triggers.ts';
export {
  LoraCompatibilitySchema,
  LoraEntrySchema,
  LoraOriginSchema,
  LoraTriggerSourceSchema,
  LoraTriggerWordsInputSchema,
  LoraTriggerWordsSchema,
} from './lora.ts';
export type {
  LoraCompatibility,
  LoraEntry,
  LoraOrigin,
  LoraTriggerSource,
  LoraTriggerWords,
  LoraTriggerWordsInput,
} from './lora.ts';
// Everything lora-recommended.ts exports is part of the contract (what a LoRA's file and card recommend, and what the panel and `onart` set from it): one line.
export * from './lora-recommended.ts';
// Everything catalog-filter.ts and diffusion.ts export is part of the contract (the catalogs' filters, facets and the «Дифузія» shapes): one line each.
export * from './catalog-filter.ts';
export * from './diffusion.ts';
// Everything provider.ts exports is part of the contract (where a catalog row's list comes from, and the filter field that narrows by it): one line.
export * from './provider.ts';
// Everything engine-sampling.ts exports is part of the contract (the sampler and scheduler names an engine offers, and a manifest widened with them): one line.
export * from './engine-sampling.ts';
// Everything fit.ts and llm-hub.ts export is part of the contract (the fit judgement and the LLM catalog shapes): one line each.
export * from './fit.ts';
export * from './llm-hub.ts';
// Everything llm-quants.ts exports is part of the contract (a model's quants: the one it runs and where the choice goes on a delete): one line.
export * from './llm-quants.ts';
// Everything lora-chain.ts exports is part of the contract (the LoRA chain of a ComfyUI graph, shared by the adapters): one line.
export * from './lora-chain.ts';
// Everything graph-recipes.ts exports is part of the contract (the start image, area edit and references recipes over a graph's anchors, shared by the adapters and the catalog): one line.
export * from './graph-recipes.ts';
// The kinds of painted area and the channel each is painted in, the detail pass's request and boxes: one owner for every door that paints or reads a mask.
export * from './area-mask.ts';
export * from './area-pictures.ts';
// The layout boxes a request carries to a mode that takes them, and the mode's limit: one owner for the panel, onart and MCP.
export * from './layout-boxes.ts';
// A template's own graph takes a job's pictures through its bindings (`applyPictures`): the edit templates' counterpart of the recipes.
export * from './graph-pictures.ts';
// Everything lora-hub.ts exports is part of the contract (the Hugging Face LoRA shapes, `HfRepoId`): one line.
export * from './lora-hub.ts';
// The normalized document of a description (`Doc`, 3.286) and the path of a hub picture: one line.
export * from './doc.ts';
// Everything knob.ts exports is part of the contract (a model's own knobs): one line.
export * from './knob.ts';
// Everything manifest.ts exports is part of the contract (the manifest schema, its helpers and the variant resolvers): one line.
export * from './manifest.ts';
export * from './manifest-catalog.ts';
// Everything local-model.ts exports is part of the contract (a model file of the user's own: what a scan keeps, what a row says): one line.
export * from './local-model.ts';
export { LoraHubSchema, LoraMatchSchema, ManifestLorasSchema } from './manifest-loras.ts';
export type { LoraHub, LoraMatch, ManifestLoras } from './manifest-loras.ts';
// Everything manifest-sources.ts exports is part of the contract (the variant shapes and helpers): one line, like settings.ts.
export * from './manifest-sources.ts';
// Everything template-bindings.ts exports is part of the contract (where a job value lands in a template graph; the node-id order): one line.
export * from './template-bindings.ts';
// The template catalog's entry (manifest, graph, bindings, graph hash) and the graph's canonical JSON: one line.
export * from './template-entry.ts';
export {
  ASPECT_PRESETS,
  baseModeOf,
  editsFromBase,
  initModeOf,
  maskModeOf,
  modeEditedFromBase,
  knobsOfMode,
  modeTakesLoras,
  ModelInfoSchema,
  ModelLimitsSchema,
  ModelModeInfoSchema,
  ModelModeInputsSchema,
  ModelProfileInfoSchema,
  PreviewDecoderInfoSchema,
  promptOptional,
  refModeOf,
  takesRefs,
  textModeOf,
} from './model-info.ts';
export type {
  ModelFilesSummary,
  ModelInfo,
  ModelListInput,
  ModelModeInfo,
  ModelModeInputs,
  ModelProfileInfo,
  PreviewDecoderInfo,
} from './model-info.ts';
export type { ModelLimits } from './model-info.ts';
// Everything active-downloads.ts exports is part of the contract (`models.downloads`: the files on the download chain now): one line.
export * from './active-downloads.ts';
// Everything model-files.ts exports is part of the contract (the file listing, the download shapes, the variant fit): one line, like settings.ts.
export * from './model-files.ts';
// Everything model-delete.ts exports is part of the contract (the delete, undo and hold shapes): one line.
export * from './model-delete.ts';
// Everything model-params.ts exports is part of the contract (a model's own parameters and their check): one line.
export * from './model-params.ts';
// Everything paths.ts exports (the path pair, its builders, the typed-path reader) is part of the contract.
export * from './paths.ts';
// Everything pick.ts exports (the vote, the pick journal's shapes, the comment limit, `passesVote`, `passesFavorite`) is part of the contract: one line.
export * from './pick.ts';
// `picks.list` and `turns.post`: every export of these files is public.
export * from './pick-list.ts';
// Everything postprocess.ts exports is part of the contract: the kinds, the request, the stored work and the engine's job.
export * from './postprocess.ts';
// `workspaces.*`: every export of this file is public.
export * from './workspace.ts';
// `GET /looks/material/<name>.svg`: the document of a Material Symbols icon, written by the server and read by the SPA.
export * from './material-glyph.ts';
export {
  freeName,
  newProjectRoot,
  slugify,
  uniqueSlug,
  workspaceFolder,
  workspacePlace,
} from './names.ts';
export { anchorOf, blockPlaced, placementOf } from './placement.ts';
export type { Placement } from './placement.ts';
// `anonymous.*`: every export of this file is public.
export * from './anonymous.ts';
// `project.*` likewise: the file's own exports, none private.
export * from './project.ts';
export {
  AdvancedSchema,
  AgentAuthorSchema,
  AspectSchema,
  AuthorKindSchema,
  AuthorSchema,
  DEFAULT_ASPECT,
  DEFAULT_PROFILE_NAME,
  GenerationRequestSchema,
  IF_NOT_LOADED_POLICIES,
  IfNotLoadedSchema,
  ImageRefSchema,
  LoraUseSchema,
  MAX_REQUEST_SIZE,
  MAX_SEEDS_PER_REQUEST,
  MoreFramesInputSchema,
  planSeeds,
  RequestSizeSchema,
  SEED_LIMIT,
  SeedSchema,
  SeedsSchema,
  SIZE_WITH_ASPECT_MESSAGE,
  StoredGenerationRequestSchema,
} from './request.ts';
export type {
  Advanced,
  Aspect,
  AgentAuthor,
  Author,
  AuthorKind,
  GenerationRequest,
  IfNotLoaded,
  ImageRef,
  LoraUse,
  MoreFramesInput,
  RequestSize,
  Seeds,
  StoredGenerationRequest,
} from './request.ts';
export * from './refine.ts';
export { wholeFrameMask } from './whole-mask.ts';
export { REQUEST_ISSUE_CODES, RequestIssueSchema, validateRequest } from './request-check.ts';
export type { RequestIssue } from './request-check.ts';
export { otherModelRequest, RETARGET_DROPS, retargetRequest } from './request-retarget.ts';
export type { RetargetDrop, Retargeted } from './request-retarget.ts';
export { rpcLinkFetch } from './rpc-fetch.ts';
export {
  DrawBoxSchema,
  drawnSize,
  EngineInputSchema,
  EngineJobSchema,
  engineInputsOf,
  engineJobOf,
  inputName,
  jobImages,
  jobReads,
  ResolvedImageSchema,
  ResolvedJobSchema,
  ResolvedLoraSchema,
} from './resolved-job.ts';
export type {
  DrawBox,
  EngineInput,
  EngineJob,
  ResolvedImage,
  ResolvedJob,
  ResolvedLora,
} from './resolved-job.ts';
export * from './system.ts';
export { DEFAULT_THREAD_SLUG, ThreadEnsureInputSchema, ThreadSchema } from './thread.ts';
export type { Thread, ThreadEnsureInput } from './thread.ts';
export { TurnSchema } from './turn.ts';
export type { Turn } from './turn.ts';
export {
  ImportListItemSchema,
  ImportSummarySchema,
  NoteListItemSchema,
  NoteSummarySchema,
  TurnFrameSummarySchema,
  TurnJobSummarySchema,
  TurnListEntrySchema,
  TurnListItemSchema,
  TurnListPageSchema,
  SHEET_FRAMES_MAX,
  TurnSheetInputSchema,
  TurnSheetSchema,
  TurnSummarySchema,
  TurnsListInputSchema,
} from './turn-summary.ts';
export type {
  ImportListItem,
  ImportSummary,
  NoteListItem,
  NoteSummary,
  TurnFrameSummary,
  TurnJobSummary,
  TurnListEntry,
  TurnListItem,
  TurnListPage,
  TurnSheetInput,
  TurnSheetResult,
  TurnSummary,
  TurnsListInput,
} from './turn-summary.ts';
export * from './turn-post.ts';
export * from './https.ts';
export * from './access.ts';
export * from './remote-rights.ts';
export * from './remote-provider.ts';
export * from './source-keys.ts';
export * from './agent-view.ts';
export * from './agent-doors.ts';
export * from './restart.ts';
export * from './procedure-effects.ts';
export {
  agentProcedure,
  agentProcedures,
  contractProcedure,
  contractProcedures,
  type ContractProcedure,
} from './api-procedures.ts';
// Everything settings.ts exports is part of the contract: one line, so a new setting needs no edit here.
export * from './settings.ts';
// Everything storage.ts exports is part of the contract (the disk usage's shapes, the trash period's setting): one line.
export * from './storage.ts';
// Everything transfer.ts exports is part of the contract (the settings and gallery files' shapes, the export's status): one line.
export * from './transfer.ts';
// Everything report.ts exports is part of the contract (the support report's shapes, bounds and status): one line.
export * from './report.ts';
// Everything size-at-area.ts exports is part of the contract: the one size formula of «Розмір» and the grid math around it.
export * from './size-at-area.ts';
// What a saved profile means on a model (the panel and `onart run --profile` both call it).
export * from './profile-expansion.ts';
export * from './third-party.ts';
export * from './job-settled.ts';
// Everything prompt.ts exports is part of the contract (the helper's procedures and their shapes): one line, as for settings.ts.
export * from './prompt.ts';
export { expandMatrix, MAX_ACT_FRAMES, matrixSize, sharedSeeds } from './prompt-matrix.ts';
// `board.*`: the workspace's board and its layout; every export of these files is public.
export * from './board.ts';
export * from './board-layout.ts';
export * from './row-plan.ts';
