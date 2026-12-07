import { AppError, HfRepoIdSchema } from '@onart/contracts';

import { hubFailure } from './hf-errors.ts';

const REVISION = /^[0-9a-f]{40}$/;

/**
 * A repo id that passed the contracts' rule; anything else never becomes part of a URL.
 * @throws {AppError} `INVALID_INPUT` for an id that is not `<owner>/<repo>` (or has a `.` / `..` segment).
 */
export function checkedId(id: string): string {
  const parsed = HfRepoIdSchema.safeParse(id);
  if (!parsed.success || parsed.data.split('/').some((part) => part === '.' || part === '..')) {
    throw new AppError('INVALID_INPUT', `${id} is not a Hugging Face repo id`);
  }
  return parsed.data;
}

/**
 * The resolver URL of a file at a commit; the id, the 40-hex revision and each path segment are checked, and the
 * path is encoded.
 * @throws {AppError} `INVALID_INPUT` for anything that could build another URL.
 */
export function resolveUrl(baseUrl: string, id: string, revision: string, path: string): string {
  const repo = checkedId(id);
  const parts = path.split('/');
  if (
    !REVISION.test(revision) ||
    parts.some((part) => part === '' || part === '.' || part === '..')
  ) {
    throw new AppError('INVALID_INPUT', `${repo}@${revision}/${path} is not a pinned file`);
  }
  return `${baseUrl}/${repo}/resolve/${revision}/${parts.map(encodeURIComponent).join('/')}`;
}

/** The JSON of an answer, or the `format` failure when the body is not JSON. `source` is the host's name in the message. */
export async function jsonOf(response: Response, source = 'Hugging Face'): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw hubFailure('format', `${source} answered something that is not JSON`, {}, error);
    }
    throw error;
  }
}
