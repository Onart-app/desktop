// The hub module: the kit every Hugging Face catalog («LoRA», «LLM», «Дифузія») runs on. A catalog is a
// configuration of it, never a copy: it gives the kit its header rule, its description rule, the files it reads headers of
// and the folder it installs under, and keeps what is its own (its list source, its judgement of a file, its rows).
// Raw repo shapes and the generic rules on them.
export type { HubRepoRaw, HubSiblingRaw, HubWidgetRaw } from './domain/types.ts';
export {
  isNsfw,
  licenseLinkOf,
  repoName,
  repoTitle,
  repoUrl,
  timestampOf,
  widgetPrompts,
} from './domain/marks.ts';
export { licenseClassField } from './domain/license.ts';
export { repoDownloadOf } from './domain/repo-download.ts';
export { plainDoc } from './domain/readme.ts';
export { flattenDoc } from './domain/doc-text.ts';
export {
  detailIsCurrent,
  downloadableFile,
  downloadableFiles,
  imageCandidates,
  installPlace,
  pinnedUrl,
  sameFileKey,
} from './domain/files.ts';
export type { DownloadableFile } from './domain/files.ts';

// Paged catalogs: a timestamp as a sort key and the page cut; the filter and the
// counts of a catalog like a web shop, which «Дифузія» uses too.
export { pageOf, rowsToFill, timeOf } from './domain/paging.ts';
export {
  adultField,
  billionsOf,
  countFacets,
  hiddenCount,
  matchesNarrow,
  matchFilters,
  memoryField,
  sizeClass,
} from './domain/facets.ts';
export type { FacetField } from './domain/facets.ts';
export { providerField, providerOfUrl } from './domain/provider.ts';
export { LOCAL_OWNER, localRepoId } from './domain/local-id.ts';
export { keysStamp, makeKeyRefusals, needsKeyField } from './domain/key.ts';
export type { KeyRefusals, KeyRefused, KeySet } from './domain/key.ts';

// The ports a catalog's infra implements, and what the server's download queue answers.
export type {
  Cached,
  CachedRepo,
  HubCache,
  ListCache,
  HubDownloads,
  HubSwap,
  HubImageClient,
  HubImages,
  HubImageType,
  HubRepoClient,
  ModelRoots,
} from './application/ports.ts';

// How a failed Hugging Face call is read into a fetch state.
export { failureOf, fetchStateOf, reasonOf } from './application/failure.ts';
export type { HubFailure } from './application/failure.ts';

// The machines: the repo loader, the background filler, the cached list, the picture source and the small helpers.
export {
  makeHubRepoDetails,
  makeHubRepoLoader,
  readmeAtCommit,
} from './application/repo-loader.ts';
export type { HubLoadedRepo, HubRepoDetails, HubRepoLoader } from './application/repo-loader.ts';
export { makeHubFiller } from './application/hub-filler.ts';
export type { HubFiller } from './application/hub-filler.ts';
export { makeCachedLoad, searchKey } from './application/cached-load.ts';
export type { RepoList } from './application/cached-load.ts';
export { makeHubImage } from './application/hub-image.ts';
export type { HubImageUseCase } from './application/hub-image.ts';
export { cardImages } from './application/card-images.ts';
export { servedDoc } from './application/doc-images.ts';
export { imagePath, makeThumbIndex } from './application/thumb-index.ts';
export type { ThumbIndex } from './application/thumb-index.ts';
export { makeBuildMemo } from './application/build-memo.ts';
export type { BuildMemo } from './application/build-memo.ts';
export { mapLimit, once } from './application/pool.ts';

// What every catalog's download plan says the same way.
export {
  assertReplaceable,
  gatedConflict,
  modelSourceOf,
  writableRoot,
} from './application/plan.ts';
