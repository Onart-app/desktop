// The template-catalog module: ComfyUI workflow templates turned into catalog entries: the UI → API converter, the binder that
// finds where a job's values land, the planner of the model files and the known-files check. Pure; the sources (the templates
// index, Hugging Face, the engine's node list) come in through `application/ports.ts`.
export { LOADERS, specClasses } from './domain/allow.ts';
export { bindGraph } from './domain/bind.ts';
export type { Bound, Proposal } from './domain/bind.ts';
export type { BindRefusal } from './domain/bind-read.ts';
export { convertWorkflow } from './domain/convert.ts';
export type { Converted, Refusal, Warning } from './domain/convert.ts';
export { NOT_GENERATORS } from './domain/generators.ts';
export { FileRefusal } from './domain/files.ts';
export type { KnownFile, RepoView } from './domain/files.ts';
export { findClashes, knownFiles } from './domain/known.ts';
export type { OwnedManifest, SourcesJson } from './domain/known.ts';
export type { ModelRef, UiInput, UiNode, UiSubgraph, UiWorkflow } from './domain/ui.ts';
export { planRoles } from './application/plan.ts';
export type { PlannedRole, PlannedVariant } from './domain/planned.ts';
export { baseModelsOf } from './application/bases.ts';
export type { BaseDeps } from './application/bases.ts';
export type {
  FamilySearch,
  FileHeaderReader,
  InstalledHeader,
  RepoLookup,
  StoredMatches,
} from './application/ports.ts';
export { learnMatches, matchKeyOf } from './application/learn-match.ts';
export { deriveLoraMatch, weightsRoleOf, withDerivedMatch } from './domain/derive-match.ts';
export type { SearchHit } from './domain/bases.ts';
export { buildCatalog } from './application/build-catalog.ts';
export { graphIssues } from './application/bind-template.ts';
export { currentEntries, heldVersions, isNewer, servedEntries } from './application/versions.ts';
export type { CatalogBuildDeps } from './application/build-catalog.ts';
export type {
  EntryStore,
  StoredCatalog,
  TemplateIndex,
  TemplateIndexSource,
} from './application/ports.ts';
export {
  buildEntry,
  GENERIC_LORA_KEYS,
  nextVersion,
  rolesTable,
  withKnobs,
  withLoraBlock,
  withMissingRoles,
  withOwnSampling,
  withReviewedWords,
  withSignature,
} from './domain/entry-build.ts';
export { withSeedSizes, withSeedSteps } from './domain/seed-steps.ts';
export { mainFileOf, readFileHeader } from './domain/signature.ts';
export type { FileRead, FileShape, MainFile } from './domain/signature.ts';
export { signatureOf } from './application/signature.ts';
export { idOf } from './domain/derive.ts';
export { knobsOf } from './domain/knobs.ts';
export type { KnobSplice, ReadKnobs } from './domain/knobs.ts';
export { anchorsOf } from './domain/bind-recipe.ts';
export { modesOf, offeredModes, withRecipeBlock, withRecipes } from './domain/recipe-modes.ts';
export type { BuildInput } from './domain/entry-build.ts';
export { buildInputOf } from './domain/entry-rebuild.ts';
export { licenseOf, UNKNOWN_LICENSE } from './domain/derive.ts';
export type { IndexEntry } from './domain/index-entry.ts';
export type { CatalogOverlay, Review, ReviewLicense } from './domain/review.ts';
export {
  DENIED_OWNERS,
  hasImageLoader,
  isImageLoader,
  isOpenImageTemplate,
  takesImage,
  templateKindOf,
} from './domain/select.ts';
export type { TemplateKind } from './domain/select.ts';
export { joinInto, withOwnModes } from './domain/join-modes.ts';
export { pictureModeOf } from './domain/picture-modes.ts';
export { causeText, ENGINE_UPDATE, reasonOf } from './domain/cause.ts';
export type { Reason } from './domain/cause.ts';
export type { UnbuiltRow } from './domain/unbuilt-row.ts';
export { unbuiltBeside } from './domain/unbuilt-row.ts';
export { LOCAL_SCAN_INTERVAL_MS, makeLocalModels } from './application/local-models.ts';
export { placeOfInstall } from './application/local-judgement.ts';
export type {
  InstalledCheckpoint,
  LocalModel,
  LocalModels,
  LocalModelsDeps,
} from './application/local-models.ts';
export type {
  FoundLocalFile,
  HubInstallStore,
  LocalModelFiles,
  LocalModelStore,
} from './application/ports.ts';
export { MODEL_EXTENSIONS } from './domain/local-file.ts';
export { GENERIC_FAMILY } from './domain/local-model.ts';
export {
  GGUF_HEAD_BYTES,
  isShardName,
  kindOfName,
  readLocalGguf,
  readLocalHeader,
} from './domain/local-file.ts';
export { judgeLocal } from './domain/local-model.ts';
export type { FamilyContext, LocalDraft, LocalJudgement } from './domain/local-model.ts';
