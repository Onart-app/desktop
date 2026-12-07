import { HELPER_PICTURES_MAX } from '@onart/contracts';
import { z } from 'zod';

import { readSlice } from '../hub/hf-body.ts';
import { hubFailure } from '../hub/hf-errors.ts';
import { isPictureUrl } from './pictures.ts';

import type { GitTreeRaw, HelperWebClient, OpenModelRaw } from '@onart/core';

/** What `makeHelperWeb` takes. Every option has a default for the real hosts. */
export interface HelperWebOptions {
  /** Node's `fetch`; tests pass their own. */
  fetch?: typeof fetch;
  /** OpenModelDB's list; `https://openmodeldb.info/api/v1/models.json`. */
  modelsUrl?: string;
  /** GitHub's API; `https://api.github.com`. */
  githubUrl?: string;
  /** One call may take this long; 30 s. */
  timeoutMs?: number;
}

/** The longest list read: today's is 1.5 MB. */
const MAX_LIST_BYTES = 16 * 1024 * 1024;
/** The longest tree answer read. */
const MAX_TREE_BYTES = 4 * 1024 * 1024;

const ResourceSchema = z.object({
  platform: z.string(),
  type: z.string(),
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  urls: z.array(z.string()),
});

const ModelSchema = z.object({
  name: z.string().min(1),
  author: z.union([z.string(), z.array(z.string())]).optional(),
  license: z.string().nullish(),
  tags: z.array(z.string()).default([]),
  description: z.string().nullish(),
  date: z.string().nullish(),
  architecture: z.string().nullish(),
  scale: z.number().positive().nullish(),
  resources: z.array(z.unknown()).default([]),
  images: z.array(z.unknown()).default([]),
});

/** An example the list gives: a pair (`LR` the input, `SR` the result) or a single picture (`url`), with a caption. */
const ImageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('paired'),
    LR: z.string(),
    SR: z.string(),
    caption: z.string().nullish(),
  }),
  z.object({ type: z.literal('standalone'), url: z.string(), caption: z.string().nullish() }),
]);

/** The caption of an example, trimmed and cut; `undefined` for none. */
const captionOf = (text: string | null | undefined): string | undefined => {
  const caption = text?.trim().slice(0, 300);
  return caption === undefined || caption === '' ? undefined : caption;
};

/**
 * The examples of a model the studio can fetch, the first {@link HELPER_PICTURES_MAX} in the list's order: a pair whose two sides are both
 * on a known picture host, a single picture on one. An example out of shape or on another host is left out.
 */
function picturesOf(raw: readonly unknown[]): NonNullable<OpenModelRaw['pictures']> {
  const kept = raw.flatMap((one) => {
    const image = ImageSchema.safeParse(one);
    if (!image.success) {
      return [];
    }
    const { data } = image;
    const caption = captionOf(data.caption);
    const pair = data.type === 'paired';
    const [before, after] = pair ? [data.LR, data.SR] : [undefined, data.url];
    return (before === undefined || isPictureUrl(before)) && isPictureUrl(after)
      ? [
          {
            after,
            ...(before === undefined ? {} : { before }),
            ...(caption === undefined ? {} : { caption }),
          },
        ]
      : [];
  });
  return kept.slice(0, HELPER_PICTURES_MAX);
}

const KEY = /^[\w.-]{1,120}$/;

/** One model of the list as the studio reads it; `undefined` for one that is out of shape (skipped, the others stay). */
function modelOf(id: string, raw: unknown): OpenModelRaw | undefined {
  const parsed = ModelSchema.safeParse(raw);
  if (!parsed.success || !KEY.test(id)) {
    return undefined;
  }
  const model = parsed.data;
  return {
    id,
    name: model.name,
    author: Array.isArray(model.author) ? model.author.join(', ') : model.author,
    license: model.license ?? undefined,
    tags: model.tags,
    description: model.description ?? undefined,
    date: model.date ?? undefined,
    architecture: model.architecture?.toLowerCase(),
    scale: model.scale ?? undefined,
    resources: model.resources.flatMap((resource) => {
      const file = ResourceSchema.safeParse(resource);
      return file.success
        ? [
            {
              platform: file.data.platform,
              type: file.data.type,
              bytes: file.data.size,
              sha256: file.data.sha256,
              urls: file.data.urls,
            },
          ]
        : [];
    }),
    pictures: picturesOf(model.images),
  };
}

const ListSchema = z.record(z.string(), z.unknown());

const Sha1 = z.string().regex(/^[0-9a-f]{40}$/);
const RepoSchema = z.object({ default_branch: z.string().min(1) });
const RefSchema = z.object({ object: z.object({ sha: Sha1 }) });
const TreeSchema = z.object({
  tree: z.array(
    z.object({
      path: z.string(),
      type: z.string(),
      sha: Sha1,
      size: z.number().int().nonnegative().optional(),
    }),
  ),
});

const REPO = /^[\w.-]+\/[\w.-]+$/;

/** The body's bytes, refusing one over `cap` (a declared length first, then the bytes read). */
async function boundedBytes(response: Response, cap: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > cap) {
    await response.body?.cancel().catch(() => undefined);
    throw hubFailure('too-large', 'The answer is larger than the cap', { bytes: declared });
  }
  const { bytes, exceeded } = await readSlice(response, 0, cap);
  if (exceeded) {
    throw hubFailure('too-large', 'The answer is larger than the cap', { bytes: cap });
  }
  return bytes;
}

/** The refusal an HTTP status comes to: a rate limit (429, or GitHub's 403 with no calls left) or a plain status. */
function statusFailure(response: Response, host: string) {
  const limited =
    response.status === 429 ||
    (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
  return limited
    ? hubFailure('rate-limited', `${host} answered ${String(response.status)}: too many requests`)
    : hubFailure('http', `${host} answered ${String(response.status)}`, {
        status: response.status,
      });
}

/**
 * core's `HelperWebClient` over `fetch`: OpenModelDB's model list and a GitHub repo's root files (`GET /repos/<repo>` for the default
 * branch, `/git/ref/heads/<branch>` for its commit, `/git/trees/<commit>` for the files with their sizes and git blob ids). Anonymous,
 * a list only: nothing here downloads a model. Answers are size-capped and checked with Zod; a model out of shape is skipped. A failure
 * is an `AppError` whose `details.reason` is `offline`, `rate-limited`, `http`, `too-large` or `format`.
 */
export function makeHelperWeb(options: HelperWebOptions = {}): HelperWebClient {
  const settings = {
    fetch,
    modelsUrl: 'https://openmodeldb.info/api/v1/models.json',
    githubUrl: 'https://api.github.com',
    timeoutMs: 30_000,
    ...options,
  };

  const read = async (url: string, cap: number, signal?: AbortSignal): Promise<unknown> => {
    const { host } = new URL(url);
    const signals = [
      AbortSignal.timeout(settings.timeoutMs),
      ...(signal === undefined ? [] : [signal]),
    ];
    let response: Response;
    try {
      response = await settings.fetch(url, {
        headers: { accept: 'application/json', 'user-agent': 'Onart' },
        signal: AbortSignal.any(signals),
        redirect: 'error',
      });
    } catch (error) {
      throw hubFailure('offline', `${host} cannot be reached`, {}, error);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw statusFailure(response, host);
    }
    const bytes = await boundedBytes(response, cap);
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    } catch (error) {
      throw hubFailure('format', `${host} did not answer JSON`, {}, error);
    }
  };

  const github = (path: string, signal?: AbortSignal): Promise<unknown> =>
    read(`${settings.githubUrl.replace(/\/+$/, '')}${path}`, MAX_TREE_BYTES, signal);

  return {
    openModelDb: async (signal) => {
      const list = ListSchema.safeParse(await read(settings.modelsUrl, MAX_LIST_BYTES, signal));
      if (!list.success) {
        throw hubFailure('format', 'The OpenModelDB list is not a list of models');
      }
      return Object.entries(list.data).flatMap(([id, raw]) => modelOf(id, raw) ?? []);
    },
    githubTree: async (repo, signal): Promise<GitTreeRaw> => {
      if (!REPO.test(repo)) {
        throw hubFailure('format', `${repo} is not a GitHub repository`);
      }
      const { default_branch: branch } = RepoSchema.parse(await github(`/repos/${repo}`, signal));
      const ref = RefSchema.parse(
        await github(`/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, signal),
      );
      const commit = ref.object.sha;
      const tree = TreeSchema.parse(await github(`/repos/${repo}/git/trees/${commit}`, signal));
      return {
        repo,
        commit,
        files: tree.tree.flatMap((entry) =>
          entry.type === 'blob' && entry.size !== undefined
            ? [{ path: entry.path, bytes: entry.size, blob: entry.sha }]
            : [],
        ),
      };
    },
  };
}
