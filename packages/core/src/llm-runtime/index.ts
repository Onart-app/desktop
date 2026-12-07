// The llm-runtime module: the studio's own llama-server.
// `apps/server` wires `makeLlmCatalog` and `makeLlmRuntime`.
export { makeLlmCatalog } from './application/llm-catalog.ts';
export type { LlmCatalog } from './application/llm-catalog.ts';
export { makeManageLlamaEngine } from './application/llama-engine.ts';
export type { LlamaDisk, LlamaRunStep, ManageLlamaEngine } from './application/llama-engine.ts';
export { makeLlmRuntime } from './application/llm-runtime.ts';
export type { LlmRuntime, LlmRuntimeConfig } from './application/llm-runtime.ts';
export type {
  LlmFileEntry,
  LlmFiles,
  LlmHealth,
  LlmLaunch,
  LlmLauncher,
  LlmLogReader,
  LlmOrigin,
  LlmOriginStore,
  LlmProbe,
  LlmRecord,
  LlmRecordStore,
  LlmRoot,
  LlmStarted,
} from './application/ports.ts';
export { estimateNeedMb } from './domain/estimate.ts';
export { ARCHS_BUILD, engineRuns, llamaEngineOf, notAssistantOf } from './domain/engine-archs.ts';
export { readGgufHeader, readGgufTensors } from './domain/gguf.ts';
export { profileOf } from './domain/profiles.ts';
// The file-name rules `llm-hub` classifies a repo's files with: this module is the lower one, the rules live here once.
export {
  firstPartOf,
  folderOf,
  isLaterSplitPart,
  isProjectorFile,
  isQuantName,
  isSplitFile,
  pairProjector,
  splitPartOf,
  splitSetOf,
  unsplitStem,
} from './domain/files.ts';
