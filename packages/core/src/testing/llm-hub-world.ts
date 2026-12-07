import { makeHubTime, makeMemoryHubDownloads } from '../hub/testing/index.ts';
import {
  makeLlmHubDetail,
  makeLlmHubFiller,
  makeLlmHubList,
  makeLlmRepoLoader,
  makePlanLlmDownload,
} from '../llm-hub/index.ts';
import {
  detailedGguf,
  listedGguf,
  makeFakeLlmHubClient,
  makeMemoryLlmHubCache,
  makeMemoryLlmInstalled,
  makeMemoryLlmModels,
} from '../llm-hub/testing/index.ts';
import { estimateNeedMb, readGgufHeader } from '../llm-runtime/index.ts';
import { ggufBytes, modelPairs } from '../llm-runtime/testing/index.ts';
import { makeFakeGpu, makeFakeMemory } from '../system/testing/index.ts';

import type { HubSwap } from '../hub/index.ts';
import type { LlmHubListDeps, LlmInstalledFile, LlmRepoRaw } from '../llm-hub/index.ts';
import type { GgufFacts, LlmInstalled } from '@onart/contracts';

/** The writable model root of the LLM hub world. */
const LLM_HUB_ROOT = 'C:\\Models';
/** The GPU and RAM of the world, in MiB: the owner's RTX 3080 Ti and 64 GB. */
const LLM_GPU_MB = 12_288;
const LLM_RAM_MB = 65_536;

/** What `makeLlmHubWorld` can set up. */
export interface LlmHubWorldOptions {
  /** The GPU's total memory in MiB; `null` = no nvidia-smi. Default {@link LLM_GPU_MB}. */
  gpuMb?: number | null;
  /** The PC's RAM in MiB; `null` = unreadable. Default {@link LLM_RAM_MB}. */
  ramMb?: number | null;
  /** The model roots; default one writable {@link LLM_HUB_ROOT}. */
  roots?: { path: string; readOnly: boolean }[];
  /** Forward the list's fill requests to the filler (default: only record them in `filled`). */
  autoFill?: boolean;
  /** Models already on this PC. */
  installed?: LlmInstalledFile[];
  /** The same models in full, as the installed list shows them: the list adds the ones no repo claims as the user's own. */
  models?: LlmInstalled[];
  /** What lets a newer revision take the path of an installed file; none by default (such a download is refused). */
  swap?: HubSwap;
  /** The list's own knobs: the cache lifetimes, the back-off, and how many repos one call hands the filler. */
  list?: Pick<LlmHubListDeps, 'catalogTtlMs' | 'searchTtlMs' | 'retryMs'>;
}

/** A repo the world should serve. */
export interface SeedLlmRepo {
  id: string;
  /** Files of the repo; a projector is a name with `mmproj`. */
  files?: { path: string; bytes?: number }[];
  /** The bytes every model file of the repo answers; default {@link headerBytes} (a Qwen3.5-4B-like header). */
  header?: Uint8Array;
  /** Characters of description in the default header: over 64 KiB makes the filler read twice, over 256 KiB makes the header unreadable. */
  padding?: number;
  /** Cuts the default header to this many bytes. */
  truncateTo?: number;
  /** Fields of the list answer. */
  listed?: Partial<LlmRepoRaw>;
  /** Fields of the repo answer. */
  detailed?: Partial<LlmRepoRaw>;
  readme?: string;
  /** The list that holds it: an author's (default: the repo's author), `wide` (all of Hugging Face by downloads) or `search:<text>`; `none` serves it by id only. */
  via?: string;
}

/** The model the default header describes: a Qwen3.5-4B-like text model. */
const SHAPE = {
  architecture: 'qwen35',
  name: 'Qwen3.5-4B',
  blocks: 32,
  contextLength: 262_144,
  embedding: 2560,
  heads: 16,
  headsKv: 4,
  fullAttentionInterval: 4,
} as const;

/** The bytes of a GGUF header like {@link SHAPE}'s, with `padding` characters of description and cut to `truncateTo`. */
function headerBytes(padding = 0, truncateTo?: number): Uint8Array {
  return ggufBytes(
    [
      ...modelPairs(SHAPE),
      ['general.size_label', { str: '4B' }],
      ...(padding > 0 ? ([['general.description', { str: 'x'.repeat(padding) }]] as const) : []),
    ],
    truncateTo === undefined ? {} : { truncateTo },
  );
}

/** The facts the default header holds. */
const DEFAULT_FACTS = (readGgufHeader(headerBytes()) as { facts: GgufFacts }).facts;

/** A GPU reading of `totalMb` MiB, all of it free; `null` = no reading. */
const gpuReading = (totalMb: number | null) =>
  totalMb === null ? null : { name: 'Fake GPU', totalMb, freeMb: totalMb, foreign: [] };

/** A RAM reading of `totalMb` MiB, all of it free; `null` = no reading. */
const ramReading = (totalMb: number | null) =>
  totalMb === null ? null : { totalMb, freeMb: totalMb };

/** The fakes under the hub: a scripted Hugging Face client, memory caches, probes, a clock and timers. */
function makeFakes(options: LlmHubWorldOptions) {
  const { gpuMb = LLM_GPU_MB, ramMb = LLM_RAM_MB } = options;
  return {
    ...makeHubTime('2026-10-19T10:00:00.000Z'),
    client: makeFakeLlmHubClient(),
    cache: makeMemoryLlmHubCache(),
    downloads: makeMemoryHubDownloads(),
    installed: makeMemoryLlmInstalled(options.installed ?? []),
    models: makeMemoryLlmModels(options.models ?? []),
    gpu: makeFakeGpu(gpuReading(gpuMb)),
    memory: makeFakeMemory(ramReading(ramMb)),
  };
}

/** The use cases wired over the fakes, with recorders of what the list asked the filler for and what changed. */
function makeUseCases(fakes: ReturnType<typeof makeFakes>, options: LlmHubWorldOptions) {
  const { clock, timers, client, cache, downloads, installed, models, gpu, memory } = fakes;
  const filled: string[][] = [];
  let changes = 0;
  // the filler is built before the list it changes the rows of
  let listChanged: (repos?: readonly string[]) => void = () => undefined;
  const filler = makeLlmHubFiller({
    client,
    cache,
    clock,
    timers,
    onChanged: (repos) => {
      changes += 1;
      listChanged(repos);
    },
  });
  const listing = makeLlmHubList({
    client,
    cache,
    clock,
    gpu,
    memory,
    installed,
    models,
    downloads,
    ...options.list,
    fill: (repos) => {
      filled.push(repos.map((repo) => repo.id));
      if (options.autoFill === true) {
        filler.enqueue(repos);
      }
    },
  });
  listChanged = listing.changed;
  const loader = makeLlmRepoLoader({ client, cache, clock });
  const common = {
    client,
    cache,
    clock,
    installed,
    downloads,
    source: listing.source,
    loader,
  };
  return {
    filled,
    changes: () => changes,
    filler,
    loader,
    list: listing.list,
    facets: listing.facets,
    changed: listing.changed,
    source: listing.source,
    detail: makeLlmHubDetail({ ...common, gpu, memory, filler }),
    plan: makePlanLlmDownload({
      ...common,
      roots: () => options.roots ?? [{ path: LLM_HUB_ROOT, readOnly: false }],
      ...(options.swap === undefined ? {} : { swap: options.swap }),
    }),
  };
}

/** Puts a repo in the list it is found by: its author's, a search's, or none. */
function list(client: ReturnType<typeof makeFakeLlmHubClient>, repo: SeedLlmRepo): void {
  const listed = listedGguf(repo.id, repo.listed);
  const via = repo.via ?? `author:${listed.author}`;
  if (via !== 'none') {
    client.content.lists[via] = [...(client.content.lists[via] ?? []), listed];
  }
}

/** Serves a repo's README and file bytes from the scripted client. */
function serveFiles(
  client: ReturnType<typeof makeFakeLlmHubClient>,
  repo: SeedLlmRepo,
  files: readonly { path: string }[],
): void {
  if (repo.readme !== undefined) {
    client.content.readmes[repo.id] = repo.readme;
  }
  const bytes = repo.header ?? headerBytes(repo.padding, repo.truncateTo);
  for (const file of files) {
    client.content.files[`${repo.id}:${file.path}`] = bytes;
  }
}

/**
 * The llm-hub use cases over fakes: a scripted Hugging Face client, memory caches, a fake GPU and RAM, a fixed clock and
 * manual timers, and the fake of `llm-runtime`'s pure functions under them.
 */
export function makeLlmHubWorld(options: LlmHubWorldOptions = {}) {
  const fakes = makeFakes(options);
  const { client } = fakes;
  return {
    ...fakes,
    ...makeUseCases(fakes, options),
    /** Serves a repo: its list entry, its repo answer, its README and its files' bytes. Returns the repo answer. */
    seed: (repo: SeedLlmRepo): LlmRepoRaw => {
      const files = repo.files ?? [{ path: 'model-Q4_K_M.gguf' }];
      const detailed = detailedGguf(repo.id, files, repo.detailed);
      client.content.repos[repo.id] = detailed;
      list(client, repo);
      serveFiles(client, repo, files);
      return detailed;
    },
    /**
     * The memory the estimate gives a quant of `modelBytes` with a projector of `projectorBytes` at the catalog's 8k
     * context, judged with the default header's facts or, with `facts: false`, without them.
     */
    need: (modelBytes: number, projectorBytes: number, { facts = true } = {}): number =>
      estimateNeedMb({
        modelBytes,
        projectorBytes,
        context: 8192,
        ...(facts ? { facts: DEFAULT_FACTS } : {}),
      }),
    /** A file of a seeded repo as the repo call lists it: its size and hash. */
    file: (repo: string, path: string): { path: string; bytes: number; sha256: string } => {
      const found = client.content.repos[repo]?.siblings.find((one) => one.path === path);
      if (found?.bytes === undefined || found.sha256 === undefined) {
        throw new Error(`${repo} has no seeded file ${path}`);
      }
      return { path, bytes: found.bytes, sha256: found.sha256 };
    },
  };
}
