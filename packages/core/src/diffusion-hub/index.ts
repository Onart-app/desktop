// The diffusion-hub module: the «Дифузія» catalog: the models the studio can
// download and run, marked by how they fit this PC. The factories are wired by `apps/server`.
export { makeDiffusionCatalog } from './application/catalog.ts';
export type { DiffusionCatalogUseCase } from './application/catalog.ts';
export { makeDiffusionDetail } from './application/detail.ts';
export type { DiffusionDetailDeps, DiffusionDetailUseCase } from './application/detail.ts';
export { makeDiffusionFacets } from './application/facets.ts';
export type { DiffusionFacets } from './application/facets.ts';
export { makeDiffusionHub } from './application/hub.ts';
export type { DiffusionHubCache } from './application/hub-ports.ts';
export { makeDiffusionRows, memoryBudget } from './application/rows.ts';
export { hubModelId } from './domain/hub-repo.ts';
export type { DiffusionRowsDeps, RowsSource } from './application/rows.ts';
export { holdsAnyFile, isCatalogManifest, modelFilesSummary } from './domain/catalog-row.ts';
export type {
  CatalogManifest,
  FilePresence,
  MemoryBudget,
  UnbuiltTemplate,
} from './domain/catalog-row.ts';
export { localModelFits } from './domain/local-fit.ts';
export { diffusionNeedMb } from './domain/need.ts';
export type { RoleVariants } from './domain/need.ts';
export { fitDefaultVariants, runsOn } from './domain/variant-pick.ts';
