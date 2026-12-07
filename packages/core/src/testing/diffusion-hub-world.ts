import {
  fitDefaultVariants,
  makeDiffusionCatalog,
  makeDiffusionDetail,
  makeDiffusionFacets,
  makeDiffusionRows,
} from '../diffusion-hub/index.ts';
import { catalogManifest, makeFakePresence } from '../diffusion-hub/testing/index.ts';
import { makeThumbIndex } from '../hub/index.ts';
import { makeFakeHubClient, makeMemoryLoraHubCache } from '../lora-hub/testing/index.ts';
import { makeFakeGpu, makeFakeMemory, makeFixedClock } from '../system/testing/index.ts';

import type { CatalogSpec } from '../diffusion-hub/testing/index.ts';
import type {
  CatalogManifest,
  DiffusionRowsDeps,
  RoleVariants,
  UnbuiltTemplate,
} from '../diffusion-hub/index.ts';
import type { HubImagePath, Manifest, ModelId, ModelParams } from '@onart/contracts';

/** The GPU and RAM of the world, in MiB: the owner's RTX 3080 Ti and 64 GB. */
const DIFFUSION_GPU_MB = 12_288;
const DIFFUSION_RAM_MB = 65_536;

/** What `makeDiffusionHubWorld` can set up. */
export interface DiffusionHubWorldOptions {
  /** The models of the catalog, as specs ({@link catalogManifest}) or ready manifests. */
  models?: readonly (CatalogSpec | CatalogManifest)[];
  /** The GPU's total memory in MiB; `null` = no nvidia-smi. Default {@link DIFFUSION_GPU_MB}. */
  gpuMb?: number | null;
  /** The PC's RAM in MiB; `null` = unreadable. Default 65,536. */
  ramMb?: number | null;
  /** Extra manifests that are no catalog rows (a hand adapter without a `catalog` block). */
  others?: readonly Manifest[];
  /** Templates of the index that did not build into models, listed after the models with their reasons. */
  unbuilt?: readonly UnbuiltTemplate[];
}

const isManifest = (model: CatalogSpec | CatalogManifest): model is CatalogManifest =>
  'catalog' in model;

/** The manifests of a world: the catalog models, then the others. */
const manifestsOf = (options: DiffusionHubWorldOptions): Manifest[] => [
  ...(options.models ?? []).map((model) => (isManifest(model) ? model : catalogManifest(model))),
  ...(options.others ?? []),
];

/** What a probe option says: the figure given, the owner's default when absent, and `null` for no reading. */
const mbOf = (given: number | null | undefined, fallback: number): number | null =>
  given === undefined ? fallback : given;

const gpuReading = (totalMb: number | null) =>
  totalMb === null ? null : { name: 'RTX 3080 Ti', totalMb, freeMb: 10_000, foreign: [] };

const memoryReading = (totalMb: number | null) =>
  totalMb === null ? null : { totalMb, freeMb: 30_000 };

/** The GPU and the RAM probes of a world: the owner's by default, none for `null`. */
const probesOf = (options: DiffusionHubWorldOptions) => ({
  gpu: makeFakeGpu(gpuReading(mbOf(options.gpuMb, DIFFUSION_GPU_MB))),
  memory: makeFakeMemory(memoryReading(mbOf(options.ramMb, DIFFUSION_RAM_MB))),
});

/**
 * The diffusion-hub use cases over fakes: manifests built from specs, a presence fake, a GPU and a RAM probe the test can
 * change, a scripted Hugging Face client with a memory cache, a picture index and a fixed clock. `chosen` is what the server's single
 * function does: the user's explicit choices over `fitDefaultVariants` against the GPU now.
 */
export function makeDiffusionHubWorld(options: DiffusionHubWorldOptions = {}) {
  const manifests = manifestsOf(options);
  const { gpu, memory } = probesOf(options);
  const presence = makeFakePresence();
  const clock = makeFixedClock('2026-10-20T10:00:00.000Z');
  const client = makeFakeHubClient();
  const cache = makeMemoryLoraHubCache();
  const thumbs = makeThumbIndex();
  /** The user's explicit `models.variants` choices, by model. */
  const explicit: Record<string, RoleVariants> = {};
  /** The user's `models.params` departures, by model. */
  const params: Record<string, ModelParams> = {};
  /** The committed thumbnails the server would have registered, by model. */
  const committed: Record<string, HubImagePath> = {};

  /** The budget the server hands the rows: a fresh reading, and the last good total when a reading has none. */
  let lastGoodMb: number | null = null;
  const budgetMb = async (): Promise<number | null> => {
    const reading = await gpu.read();
    if (reading !== null && reading.totalMb > 0) {
      lastGoodMb = reading.totalMb;
    }
    return lastGoodMb;
  };
  const rowsDeps: DiffusionRowsDeps = {
    manifests: () => manifests,
    presence: (manifest) => presence.presence(manifest),
    chosen: (manifest) => ({
      ...fitDefaultVariants(manifest, gpu.reading?.totalMb ?? null),
      ...explicit[manifest.id],
    }),
    budgetMb,
    memory,
    thumb: (id: ModelId) => committed[id],
    unbuilt: () => options.unbuilt ?? [],
  };
  const rows = makeDiffusionRows(rowsDeps);
  return {
    manifests,
    gpu,
    memory,
    presence,
    clock,
    client,
    cache,
    thumbs,
    explicit,
    params,
    committed,
    rows,
    catalog: makeDiffusionCatalog(rowsDeps, rows),
    facets: makeDiffusionFacets(rowsDeps, rows),
    detail: makeDiffusionDetail(
      { ...rowsDeps, client, cache, thumbs, clock, params: () => params },
      rows,
    ),
  };
}
