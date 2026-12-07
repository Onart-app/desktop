// The helper-hub module: the catalog of the small models beside the generators (preview decoders, cut-outs, upscalers), a configuration of
// the hub kit (`../hub`): its sources, the rows the folders lay over them, the order, and the download plan. The factories are wired by `apps/server/src/helper-hub.ts`, the types are what infra implements.
export { makeHelperCatalog, pickFrom } from './application/catalog.ts';
export { decoderKeysInUse } from './application/decoder-busy.ts';
export { makeDecoderFacts } from './application/decoder-facts.ts';
export type {
  DecoderFacts,
  DecoderFactStore,
  StoredDecoderFact,
} from './application/decoder-facts.ts';
export { previewDecoderOf } from './domain/decoders.ts';
export type { FitModel } from './domain/decoders.ts';
export type { HelperCatalog, HelperPick, HelperSnapshot } from './application/catalog.ts';
export { makeHelperLeftovers } from './application/leftovers.ts';
export type { HelperLeftover, HelperLeftovers } from './application/leftovers.ts';
export { makePlanHelperDownload } from './application/plan-download.ts';
export type { HelperDownloadPlan, PlanHelperDownload } from './application/plan-download.ts';
export { makeHelperSources, SOURCE_KEYS } from './application/list-sources.ts';
export type { HelperSources } from './application/list-sources.ts';
export type {
  HelperCache,
  HelperFolders,
  HelperHubClient,
  HelperOrigin,
  HelperOriginStore,
  HelperWebClient,
} from './application/ports.ts';
export {
  HELPER_KIND_TABLE,
  isKindFile,
  isOwnFolder,
  kindOfTarget,
  pickRefusal,
  primaryFolderOf,
  runnerOfFile,
  takesDegrid,
} from './domain/kinds.ts';
export type { HelperKindSpec } from './domain/kinds.ts';
export { claimedFilesOf, entryFiles, isSeveralFiles } from './domain/files.ts';
export type { EntryFile } from './domain/files.ts';
export type { HelperEntry, HelperEntryPicture, LocalHelperFile } from './domain/entry.ts';
export type { GitTreeRaw, OpenModelRaw, OpenModelResource } from './domain/sources.ts';
