/**
 * The Hugging Face lookup of the template catalog: infra's anonymous `makeHfClient` reads a repo's commit, files, sizes and LFS
 * hashes, and its tags and licence. A renamed repo is followed through the redirect and answered under its new id, so pinned URLs
 * name the repo that exists today.
 */
import { AppError } from '@onart/contracts';
import { FileRefusal } from '@onart/core';

import { makeHfClient } from '../hub/hf-client.ts';

import type { RepoLookup } from '@onart/core';

const API_MODELS = /^https:\/\/huggingface\.co\/api\/models\/([\w.-]+\/[\w.-]+)(?:[?#]|$)/;

/** A repo that is gone, needs a login or is no repo id at all (it comes from a template) is a refusal of that template's files; any other failure (offline, rate limit) stays an error. */
function asRefusal(error: unknown, id: string): unknown {
  if (error instanceof AppError) {
    if (error.code === 'INVALID_INPUT') {
      return new FileRefusal('file-missing', 'the template names no well-formed repo');
    }
    const details = error.details as { reason?: unknown; status?: unknown } | undefined;
    if (details?.reason === 'gated') {
      return new FileRefusal('gated', `${id} needs a Hugging Face login`);
    }
    if (details?.reason === 'http' && details.status === 404) {
      return new FileRefusal('file-missing', `${id} is not on Hugging Face`);
    }
  }
  return error;
}

/** A lookup over Hugging Face; `fetchImpl` is for tests. */
export function makeRepoLookup(fetchImpl: typeof fetch = fetch): RepoLookup {
  const seen: string[] = []; // the repo ids of the API calls of one lookup, the last being the repo after redirects
  const recording: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const match = API_MODELS.exec(url);
    if (match !== null) {
      seen.push(match[1] ?? '');
    }
    return fetchImpl(input, init);
  };
  const client = makeHfClient({ fetch: recording });
  return async (id) => {
    seen.length = 0;
    const repo = await client.repo(id).catch((error: unknown) => {
      throw asRefusal(error, id);
    });
    if (repo.sha === undefined) {
      throw new Error(`Hugging Face gave no commit for ${id}`);
    }
    return {
      id: seen.at(-1) ?? id,
      sha: repo.sha,
      gated: repo.gated,
      tags: repo.tags,
      ...(repo.license === undefined ? {} : { license: repo.license }),
      files: repo.siblings.map((one) => ({
        path: one.path,
        ...(one.bytes === undefined ? {} : { bytes: one.bytes }),
        ...(one.sha256 === undefined ? {} : { sha256: one.sha256 }),
      })),
    };
  };
}
