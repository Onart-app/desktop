import { AppError, ModelSourceSchema, providerOfRepo } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { pinnedUrl } from '../domain/files.ts';

import type { DownloadableFile } from '../domain/files.ts';
import type { HubSwap, ModelRoots } from './ports.ts';
import type { ModelSource } from '@onart/contracts';

// What every catalog's download plan says the same way: the refusals, the pinned source and the writable root.

/** What each source calls its credential, for the refusal's message; the UI words it from `details.source` and the reason. */
const SOURCE_NAMES = {
  huggingface: { site: 'Hugging Face', credential: 'token' },
  civitai: { site: 'Civitai', credential: 'key' },
} as const;

/**
 * The refusal of a repo whose files need a key or token (a gated Hugging Face repo, any Civitai file; `details.source` names the source).
 * With none stored it is `gated` (the key is the user's to add). When the call that failed went out with one (`cause`: the client's
 * `gated` failure, `details.keySent`), the source refuses this account (a licence not accepted on the site, no access, a wrong key):
 * `denied`, carrying the source's own words (`details.message`) when it gave any.
 */
export const gatedConflict = (repo: string, cause?: unknown): AppError => {
  const source = providerOfRepo(repo);
  const { site, credential } = SOURCE_NAMES[source];
  const said = cause instanceof AppError ? cause.details : undefined;
  if (said?.keySent !== true) {
    return conflictRefusal('gated', `${repo} needs a ${site} ${credential}`, { repo, source });
  }
  return conflictRefusal(
    'denied',
    `${site} refused the ${credential} for ${repo}: it is not valid for this file or account`,
    { repo, source, ...(typeof said.message === 'string' ? { message: said.message } : {}) },
    cause,
  );
};

/** The refusal of a file whose path another revision already holds and that the studio may not move aside: it must be removed first. */
const outdatedConflict = (repo: string, path: string, installed: string): AppError =>
  conflictRefusal(
    'outdated',
    `${installed} is an older revision of ${path} from ${repo}: remove it to download the new one`,
    { repo, path, installed },
  );

/**
 * Lets a newer revision of an installed file take its path (it downloads beside the old one, is verified, and only then
 * swaps): resolves when the catalog's `swap` says the old file `installed` may be moved aside. Without a swap, or when the old file
 * is not provably the studio's, it refuses with {@link outdatedConflict}; the helper running on it or a job loading it refuse as the
 * swap says.
 * @throws {AppError} `CONFLICT` (`outdated`, `active-llm`, `busy`).
 */
export async function assertReplaceable(
  swap: HubSwap | undefined,
  repo: string,
  path: string,
  installed: string,
): Promise<void> {
  if (swap === undefined) {
    throw outdatedConflict(repo, path, installed);
  }
  try {
    await swap.check(installed);
  } catch (error) {
    throw isOutdatedRefusal(error) ? outdatedConflict(repo, path, installed) : error;
  }
}

const isOutdatedRefusal = (error: unknown): boolean =>
  error instanceof AppError && error.details?.reason === 'outdated';

/**
 * The `ModelSource` of a file: the pinned URL, size, hash and folder; it must pass the contracts' schema.
 * @throws {AppError} `CONFLICT` (`path`) when the address is not a pinned one.
 */
export function modelSourceOf(
  repo: string,
  revision: string,
  file: DownloadableFile,
  folder: string,
): ModelSource {
  const parsed = ModelSourceSchema.safeParse({
    url: pinnedUrl(repo, revision, file.path),
    bytes: file.bytes,
    sha256: file.sha256,
    folder,
  });
  if (!parsed.success) {
    throw conflictRefusal(
      'path',
      `Cannot save ${file.path} of ${repo}: its address is not a pinned one`,
      {
        repo,
        path: file.path,
      },
    );
  }
  return parsed.data;
}

/**
 * The model root downloads go under: the first that is not read-only.
 * @throws {AppError} `CONFLICT` (`no-model-root`) when there is none.
 */
export function writableRoot(roots: ModelRoots, repo: string, path: string): string {
  const root = roots().find((one) => !one.readOnly)?.path;
  if (root === undefined) {
    throw conflictRefusal(
      'no-model-root',
      'No model folder the studio may write to is configured',
      {
        repo,
        path,
      },
    );
  }
  return root;
}
