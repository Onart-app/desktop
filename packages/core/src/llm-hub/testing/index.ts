// The llm-hub module's fakes: listed and detailed GGUF repos, a fake Hugging Face client, an in-memory cache and the
// installed files.

import {
  fakeCommit,
  fakeSibling,
  found,
  listedRepoOf,
  makeFakeRepoClient,
  makeMemoryHubCache,
} from '../../hub/testing/index.ts';

import type {
  LlmHubCache,
  LlmHubClient,
  LlmInstalledFile,
  LlmInstalledModels,
  LlmInstalledSource,
  LlmRepoRaw,
} from '../application/ports.ts';
import type { FakeCalls, MemoryHubCache } from '../../hub/testing/index.ts';
import type { GgufHeader, LlmInstalled } from '@onart/contracts';

// In-memory fakes of the ports of `core/llm-hub`: a scripted Hugging Face client, memory caches and the
// list of models on this PC.

/** The size a fixture `.gguf` file has when a test names none. */
const GGUF_BYTES = 4_000_000_000;

/** A repo of the list call: no sizes, hashes or commit, the header facts the list expands. */
export const listedGguf = (id: string, overrides: Partial<LlmRepoRaw> = {}): LlmRepoRaw => ({
  ...listedRepoOf(id, { tags: ['gguf'], pipelineTag: 'text-generation' }),
  ...overrides,
});

/** The same repo as the repo call answers it: with the commit and each file's size and hash. */
export const detailedGguf = (
  id: string,
  files: readonly { path: string; bytes?: number }[],
  overrides: Partial<LlmRepoRaw> = {},
): LlmRepoRaw =>
  listedGguf(id, {
    sha: fakeCommit(id),
    siblings: files.map((file) => fakeSibling(id, file.path, file.bytes ?? GGUF_BYTES)),
    ...overrides,
  });

/** What a scripted client knows. */
export interface FakeLlmHubContent {
  /** The list call per query: `author:<name>`, `search:<text>` or `wide` (all of Hugging Face, a window). */
  lists?: Record<string, LlmRepoRaw[]>;
  /** The repo call per repo id. */
  repos?: Record<string, LlmRepoRaw>;
  /** README text per repo id (missing = no README). */
  readmes?: Record<string, string>;
  /** File bytes per `<repo>:<path>`. */
  files?: Record<string, Uint8Array>;
}

/**
 * A scripted `LlmHubClient`. Its calls are logged as `list:author:<a>`, `list:search:<q>`, `list:wide`, `repo:<id>`, `readme:<id>` and
 * `range:<id>:<path>:<from>-<to>`; `hold` takes one of those kinds (`list`, `repo`, `readme`, `range`).
 */
export interface FakeLlmHubClient extends LlmHubClient, FakeCalls {
  readonly content: Required<FakeLlmHubContent>;
}

/** Builds a scripted `LlmHubClient`; a call outside its content fails like a missing page. */
export function makeFakeLlmHubClient(content: FakeLlmHubContent = {}): FakeLlmHubClient {
  const data: Required<FakeLlmHubContent> = {
    lists: {},
    repos: {},
    readmes: {},
    files: {},
    ...content,
  };
  const { run, ...client } = makeFakeRepoClient<LlmRepoRaw>(data);
  return {
    ...client,
    content: data,
    listGguf: ({ author, search }, signal) => {
      const key =
        author !== undefined
          ? `author:${author}`
          : search !== undefined
            ? `search:${search}`
            : 'wide';
      return run({ kind: 'list', label: `list:${key}`, signal }, () => ({
        repos: data.lists[key] ?? [],
      }));
    },
    rangeBytes: (...[id, , path, from, to, signal]: Parameters<LlmHubClient['rangeBytes']>) =>
      run(
        { kind: 'range', label: `range:${id}:${path}:${String(from)}-${String(to)}`, signal },
        () => found(data.files[`${id}:${path}`], path).slice(from, to + 1),
      ),
  };
}

/** An in-memory {@link LlmHubCache}; the maps are public so a test can seed or inspect them. */
export type MemoryLlmHubCache = LlmHubCache & MemoryHubCache<LlmRepoRaw, GgufHeader>;

/** Builds an empty in-memory cache. */
export const makeMemoryLlmHubCache = (): MemoryLlmHubCache =>
  makeMemoryHubCache<LlmRepoRaw, GgufHeader>();

/** The parameters an installed fixture model starts with. */
const FIXTURE_PARAMS = {
  context: 8192,
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  minP: 0.05,
  presencePenalty: 0,
} as const;

/** An installed model with no origin (a file placed by hand) that fits this PC; `over` changes its fields. */
export const ownGguf = (id: string, over: Partial<LlmInstalled> = {}): LlmInstalled => ({
  id,
  name: id.replace(/\.gguf$/i, ''),
  quant: 'Q6_K',
  bytes: GGUF_BYTES,
  vision: false,
  profile: 'general',
  recommended: FIXTURE_PARAMS,
  overrides: {},
  effective: FIXTURE_PARAMS,
  needMb: 5000,
  fit: 'full',
  contexts: [FIXTURE_PARAMS.context],
  readOnly: false,
  ...over,
});

/** The installed models in full, mutable: `models` is what `list` answers. */
export interface MemoryLlmModels extends LlmInstalledModels {
  models: LlmInstalled[];
}

/** Builds a list of installed models in full holding `models`. */
export const makeMemoryLlmModels = (models: LlmInstalled[] = []): MemoryLlmModels => {
  const source: MemoryLlmModels = { models, list: () => Promise.resolve(source.models) };
  return source;
};

/** The models on this PC, mutable: `files` is what `list` answers. */
export interface MemoryLlmInstalled extends LlmInstalledSource {
  files: LlmInstalledFile[];
}

/** Builds a list of installed models holding `files`. */
export const makeMemoryLlmInstalled = (files: LlmInstalledFile[] = []): MemoryLlmInstalled => {
  const source: MemoryLlmInstalled = { files, list: () => Promise.resolve(source.files) };
  return source;
};
