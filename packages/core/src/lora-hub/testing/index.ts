// The lora-hub module's fakes: listed and detailed LoRA repos, a fake Hugging Face client and an in-memory cache.

import { createHash } from 'node:crypto';

import {
  fakeCommit,
  fakeSibling,
  found,
  hubError,
  listedRepoOf,
  makeFakeRepoClient,
  makeMemoryHubCache,
} from '../../hub/testing/index.ts';

import type {
  CivitaiClient,
  HubClient,
  LoraHubCache,
  StoredVerdicts,
} from '../application/ports.ts';
import type { CivitaiModelRaw } from '../domain/civitai.ts';
import type { FakeCalls, MemoryHubCache } from '../../hub/testing/index.ts';
import type { Cached, HubRepoRaw } from '../../hub/index.ts';
import type { HeaderRead } from '../../loras/index.ts';

/** A repo of the list call: no sizes, hashes or commit. */
export const listedRepo = (id: string, overrides: Partial<HubRepoRaw> = {}): HubRepoRaw =>
  listedRepoOf(id, { tags: ['lora'], siblings: [{ path: 'lora.safetensors' }], ...overrides });

/** The same repo as the repo call answers it: with the commit and each file's size and hash. */
export const detailedRepo = (id: string, overrides: Partial<HubRepoRaw> = {}): HubRepoRaw =>
  listedRepo(id, {
    sha: fakeCommit(id),
    siblings: [fakeSibling(id, 'lora.safetensors')],
    ...overrides,
  });

/** An in-memory {@link LoraHubCache}; the maps are public so a test can seed or inspect them. */
export type MemoryLoraHubCache = LoraHubCache &
  MemoryHubCache<HubRepoRaw, HeaderRead> & {
    /** The kept verdicts record; a test can seed or inspect it. */
    kept: Cached<StoredVerdicts> | undefined;
  };

/** Builds an empty in-memory cache. */
export const makeMemoryLoraHubCache = (): MemoryLoraHubCache => {
  const cache: MemoryLoraHubCache = {
    ...makeMemoryHubCache<HubRepoRaw, HeaderRead>(),
    kept: undefined,
    verdicts: () => Promise.resolve(cache.kept),
    putVerdicts: (record) => {
      cache.kept = record;
      return Promise.resolve();
    },
  };
  return cache;
};

/** What a scripted client knows. */
export interface FakeHubContent {
  /** The list call per base model id. */
  lists?: Record<string, HubRepoRaw[]>;
  /** The wide search per search text (as typed; the call is logged as `search:<text>`). */
  searches?: Record<string, HubRepoRaw[]>;
  /** The repo call per repo id. */
  repos?: Record<string, HubRepoRaw>;
  /** README text per repo id (missing = no README). */
  readmes?: Record<string, string>;
  /** Header JSON per `<repo>:<path>`. */
  headers?: Record<string, unknown>;
  /** Picture bytes per URL. */
  images?: Record<string, Uint8Array>;
}

/**
 * A scripted `HubClient`. Its calls are logged as `list:<base>`, `search:<text>`, `repo:<id>`, `readme:<id>`, `header:<id>:<path>` and
 * `image:<url>`; `hold` takes one of those kinds (`list`, `search`, `repo`, `readme`, `header`, `image`).
 */
export interface FakeHubClient extends HubClient, FakeCalls {
  readonly content: Required<FakeHubContent>;
}

/** Builds a scripted `HubClient`; a call outside its content fails like a missing page. */
export function makeFakeHubClient(content: FakeHubContent = {}): FakeHubClient {
  const data: Required<FakeHubContent> = {
    lists: {},
    searches: {},
    repos: {},
    readmes: {},
    headers: {},
    images: {},
    ...content,
  };
  const { run, ...client } = makeFakeRepoClient(data);
  return {
    ...client,
    content: data,
    listAdapters: (base, signal) =>
      run({ kind: 'list', label: `list:${base}`, signal }, () => ({
        repos: data.lists[base] ?? [],
      })),
    search: (text, signal) =>
      run({ kind: 'search', label: `search:${text}`, signal }, () => ({
        repos: data.searches[text] ?? [],
      })),
    header: (id, _revision, path, signal) =>
      run({ kind: 'header', label: `header:${id}:${path}`, signal }, () =>
        found(data.headers[`${id}:${path}`], path),
      ),
    image: (url, signal) =>
      run({ kind: 'image', label: `image:${url}`, signal }, () => found(data.images[url], url)),
  };
}

/** The SHA256 a fake Civitai file has for `seed`, upper case as Civitai writes it. */
const fakeCivitaiSha = (seed: string): string =>
  createHash('sha256').update(seed).digest('hex').toUpperCase();

/**
 * A Civitai model with one version of `base` holding one primary `.safetensors` file (1 MiB, hashed from the model's id), two trained
 * words and one picture; `overrides` replace any field.
 */
export function civitaiModel(
  id: number,
  base: string,
  overrides: Partial<CivitaiModelRaw> = {},
): CivitaiModelRaw {
  return {
    id,
    name: `Model ${String(id)}`,
    creator: 'maker',
    description: `<p>About model ${String(id)}</p>`,
    nsfw: false,
    downloads: 100,
    likes: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-02-01T00:00:00.000Z',
    commercial: ['Image'],
    versions: [
      {
        id: id * 10,
        baseModel: base,
        trainedWords: ['trigger one', 'trigger two'],
        files: [
          {
            name: `model_${String(id)}.safetensors`,
            sizeKB: 1024,
            primary: true,
            format: 'SafeTensor',
            sha256: fakeCivitaiSha(`civitai:${String(id)}`),
          },
        ],
        images: [
          { url: `https://image.civitai.com/x/${String(id)}/original=true/a.jpeg`, nsfwLevel: 1 },
        ],
        earlyAccess: false,
      },
    ],
    ...overrides,
  };
}

/** What a scripted Civitai knows: the models it lists (filtered by base and query like Civitai's list) and serves by id. */
export interface FakeCivitaiClient extends CivitaiClient {
  readonly models: CivitaiModelRaw[];
  /** The calls made, in order: `list:<bases>|<query>` and `model:<id>`. */
  readonly calls: string[];
  /** Makes every call fail with `error` until `fail(undefined)`. */
  fail(error: Error | undefined): void;
}

/** Builds a scripted `CivitaiClient`; a model outside its content fails like a missing page. */
export function makeFakeCivitaiClient(models: CivitaiModelRaw[] = []): FakeCivitaiClient {
  const calls: string[] = [];
  let failure: Error | undefined;
  return {
    models,
    calls,
    fail: (error) => {
      failure = error;
    },
    list: (input) => {
      calls.push(`list:${input.bases.join(',')}|${input.query ?? ''}`);
      if (failure !== undefined) {
        return Promise.reject(failure);
      }
      const bases = input.bases.map((base) => base.toLowerCase());
      const query = input.query?.toLowerCase();
      return Promise.resolve({
        models: models.filter(
          (model) =>
            model.versions.some((version) => bases.includes(version.baseModel.toLowerCase())) &&
            (query === undefined || model.name.toLowerCase().includes(query)),
        ),
      });
    },
    model: (id) => {
      calls.push(`model:${String(id)}`);
      const model = models.find((one) => one.id === id);
      return failure !== undefined
        ? Promise.reject(failure)
        : model === undefined
          ? Promise.reject(hubError('http', { status: 404, what: String(id) }))
          : Promise.resolve(model);
    },
  };
}
