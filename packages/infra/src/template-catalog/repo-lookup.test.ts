import { FileRefusal } from '@onart/core';
import { describe, expect, it } from 'vitest';

import { makeRepoLookup } from './repo-lookup.ts';

const SHA = 'f'.repeat(40);
const LFS = 'e'.repeat(64);

/** The URL of a fetch input. */
const urlOf = (input: Parameters<typeof fetch>[0]): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** A fake Hugging Face: `old/name` was renamed to `new/name`; `gated/repo` needs a login. */
function fake(): { impl: typeof fetch; seen: string[] } {
  const seen: string[] = [];
  const answer = (url: URL): Response => {
    if (url.pathname === '/api/models/old/name') {
      return new Response(null, {
        status: 301,
        headers: { location: '/api/models/new/name?blobs=true' },
      });
    }
    if (url.pathname === '/api/models/new/name') {
      return Response.json({
        id: 'new/name',
        sha: SHA,
        gated: false,
        tags: ['diffusers', 'license:apache-2.0'],
        cardData: { license: 'apache-2.0' },
        siblings: [
          { rfilename: 'split_files/vae/ae.safetensors', size: 134, lfs: { oid: LFS, size: 335 } },
          { rfilename: 'README.md', size: 12 },
        ],
      });
    }
    if (url.pathname === '/api/models/gated/repo') {
      return Response.json({ id: 'gated/repo', sha: SHA, gated: 'auto', siblings: [] });
    }
    return new Response('{}', { status: 404 });
  };
  const impl: typeof fetch = (input) => {
    const url = new URL(urlOf(input));
    seen.push(url.pathname);
    return Promise.resolve(answer(url));
  };
  return { impl, seen };
}

describe('makeRepoLookup', () => {
  it('reads the commit, sizes, LFS sha256, tags and licence of a repo', async () => {
    const lookup = makeRepoLookup(fake().impl);
    const repo = await lookup('new/name');
    expect(repo).toEqual({
      id: 'new/name',
      sha: SHA,
      gated: false,
      tags: ['diffusers', 'license:apache-2.0'],
      license: 'apache-2.0',
      files: [
        { path: 'split_files/vae/ae.safetensors', bytes: 335, sha256: LFS },
        { path: 'README.md', bytes: 12 },
      ],
    });
  });

  it('follows a renamed repo and answers under the new id', async () => {
    const { impl, seen } = fake();
    const repo = await makeRepoLookup(impl)('old/name');
    expect(repo.id).toBe('new/name');
    expect(seen).toEqual(['/api/models/old/name', '/api/models/new/name']);
  });

  it('reports a gated repo as gated', async () => {
    expect((await makeRepoLookup(fake().impl)('gated/repo')).gated).toBe(true);
  });

  it('refuses the files of a repo that is gone as a missing file, not as a network error', async () => {
    const failure = await makeRepoLookup(fake().impl)('no/such').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(FileRefusal);
    expect((failure as FileRefusal).code).toBe('file-missing');
  });
});
