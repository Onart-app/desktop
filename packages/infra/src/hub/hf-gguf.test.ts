import { describe, expect, it } from 'vitest';

import { failureOf, json, serve, SHA } from './fake-hf.ts';
import { makeHfClient } from './hf-client.ts';

import type { Handler } from './fake-hf.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';

const HASH = 'ab'.repeat(32);

/** The pipeline tag, author and search a list call asked for. */
const askedOf = (
  url: string,
): { tag: string | null; author: string | null; search: string | null } => {
  const query = new URL(url, 'http://x').searchParams;
  return {
    tag: query.get('pipeline_tag'),
    author: query.get('author'),
    search: query.get('search'),
  };
};

/** A list answer that depends on the pipeline tag asked for. */
const byTag =
  (answers: Record<string, unknown[]>): Handler =>
  (request, response) => {
    json(response, 200, answers[askedOf(request.url ?? '').tag ?? ''] ?? []);
  };

/** Every page of every tag has a next one: the client must stop by itself. */
const endlessPagesPerTag: Handler = (request, response) => {
  const url = new URL(String(request.url), 'http://x');
  const tag = String(url.searchParams.get('pipeline_tag'));
  const page = Number(url.searchParams.get('cursor')); // no cursor: 0
  const next = `http://127.0.0.1:${String(request.socket.localPort)}/api/models?pipeline_tag=${tag}&cursor=${String(page + 1)}`;
  json(response, 200, [{ id: `owner/${tag}-${String(page)}` }], { link: `<${next}>; rel="next"` });
};

describe('listGguf', () => {
  it('asks the GGUF filter once per pipeline tag, with the expanded fields, and shapes the repos', async () => {
    const { baseUrl, seen } = await serve(
      byTag({
        'text-generation': [
          {
            id: 'unsloth/Qwen3.5-4B-GGUF',
            likes: 7,
            downloads: 1000,
            lastModified: '2026-10-03T10:00:00.000Z',
            createdAt: '2026-09-01T10:00:00.000Z',
            tags: ['gguf', 'qwen'],
            gated: false,
            pipeline_tag: 'text-generation',
            sha: SHA,
            gguf: { total: 4_205_000_000, architecture: 'qwen35', context_length: 262_144 },
            cardData: { license: 'apache-2.0', base_model: 'Qwen/Qwen3.5-4B' },
          },
        ],
        'image-text-to-text': [
          { id: 'unsloth/gemma-4-E4B-it-GGUF', gguf: { architecture: 'gemma4' } },
        ],
        'any-to-any': [{ id: 'unsloth/Qwen3.5-4B-GGUF' }],
      }),
    );

    const { repos } = await makeHfClient({ baseUrl }).listGguf({ author: 'unsloth' });

    expect(seen.map((one) => askedOf(one.url))).toEqual([
      { tag: 'text-generation', author: 'unsloth', search: null },
      { tag: 'image-text-to-text', author: 'unsloth', search: null },
      { tag: 'any-to-any', author: 'unsloth', search: null },
    ]);
    const query = new URL(`${baseUrl}${seen[0]?.url ?? ''}`).searchParams;
    expect(query.get('filter')).toBe('gguf');
    expect(query.get('sort')).toBe('downloads');
    expect(query.get('limit')).toBe('100');
    expect(query.getAll('expand[]')).toEqual([
      'gguf',
      'downloads',
      'likes',
      'lastModified',
      'createdAt',
      'gated',
      'tags',
      'pipeline_tag',
      'sha',
      'cardData',
    ]);
    expect(repos).toEqual([
      {
        id: 'unsloth/Qwen3.5-4B-GGUF',
        author: 'unsloth',
        likes: 7,
        downloads: 1000,
        createdAt: '2026-09-01T10:00:00.000Z',
        lastModified: '2026-10-03T10:00:00.000Z',
        tags: ['gguf', 'qwen'],
        gated: false,
        pipelineTag: 'text-generation',
        license: 'apache-2.0',
        widget: [],
        siblings: [],
        sha: SHA,
        gguf: { architecture: 'qwen35', contextLength: 262_144, totalParams: 4_205_000_000 },
        baseModel: 'Qwen/Qwen3.5-4B',
      },
      expect.objectContaining({
        id: 'unsloth/gemma-4-E4B-it-GGUF',
        gguf: { architecture: 'gemma4' },
      }),
    ]);
  });

  it('searches every author, one list per tag', async () => {
    const { baseUrl, seen } = await serve(byTag({ 'text-generation': [{ id: 'bob/tiny-GGUF' }] }));

    const { repos } = await makeHfClient({ baseUrl }).listGguf({ search: '  tiny llama ' });

    expect(seen).toHaveLength(3);
    expect(askedOf(seen[0]?.url ?? '')).toEqual({
      tag: 'text-generation',
      author: null,
      search: 'tiny llama',
    });
    expect(repos.map((repo) => repo.id)).toEqual(['bob/tiny-GGUF']);
  });

  it('follows Link pages and stops at five per tag', async () => {
    const { baseUrl, seen } = await serve(endlessPagesPerTag);

    const { repos } = await makeHfClient({ baseUrl }).listGguf({ author: 'owner' });

    expect(seen).toHaveLength(15);
    expect(repos).toHaveLength(15);
  });

  it('lists all of Hugging Face as a window: pages that hold the limit per tag, the most downloaded kept', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      const url = new URL(String(request.url), 'http://x');
      const tag = String(url.searchParams.get('pipeline_tag'));
      const page = Number(url.searchParams.get('cursor')); // no cursor: 0
      const next = `http://127.0.0.1:${String(request.socket.localPort)}/api/models?pipeline_tag=${tag}&cursor=${String(page + 1)}`;
      const downloads = tag === 'text-generation' ? 100 - page : 50 - page;
      json(response, 200, [{ id: `owner/${tag}-${String(page)}`, downloads }], {
        link: `<${next}>; rel="next"`,
      });
    });

    const { repos } = await makeHfClient({ baseUrl }).listGguf({ limit: 250 });

    expect(seen).toHaveLength(9);
    const query = new URL(`${baseUrl}${seen[0]?.url ?? ''}`).searchParams;
    expect([query.get('author'), query.get('search')]).toEqual([null, null]);
    expect(repos.map((repo) => repo.id)).toEqual([
      'owner/text-generation-0',
      'owner/text-generation-1',
      'owner/text-generation-2',
      'owner/image-text-to-text-0',
      'owner/any-to-any-0',
      'owner/image-text-to-text-1',
      'owner/any-to-any-1',
      'owner/image-text-to-text-2',
      'owner/any-to-any-2',
    ]);
  });

  it('asks again without sha when Hugging Face refuses the field, and remembers', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      if (request.url?.includes('expand%5B%5D=sha') === true) {
        json(response, 400, { error: 'Invalid expand' });
      } else {
        json(response, 200, [{ id: 'owner/model-GGUF' }]);
      }
    });
    const client = makeHfClient({ baseUrl });

    const { repos } = await client.listGguf({ author: 'owner' });
    const callsAfterFirst = seen.length;
    await client.listGguf({ author: 'owner' });

    expect(repos.map((repo) => repo.id)).toEqual(['owner/model-GGUF']);
    expect(callsAfterFirst).toBe(4); // one refused call, then the three tags
    expect(seen.length - callsAfterFirst).toBe(3); // no refused call the second time
  });

  it('skips a broken item and drops a base model that is no repo id', async () => {
    const { baseUrl } = await serve(
      byTag({
        'text-generation': [
          'nonsense',
          { id: 'no-slash' },
          { id: 'owner/odd', gguf: 'wide', cardData: { base_model: ['../x', 'a/b'] } },
          { id: 'owner/two', cardData: { base_model: ['A/B', 'C/D'] } },
        ],
      }),
    );

    const { repos } = await makeHfClient({ baseUrl }).listGguf({ author: 'owner' });

    expect(repos.map((repo) => [repo.id, repo.gguf, repo.baseModel])).toEqual([
      ['owner/odd', undefined, undefined],
      ['owner/two', undefined, 'A/B'],
    ]);
  });

  it.each([
    ['neither author nor search', {}],
    ['both', { author: 'a', search: 'b' }],
    ['an author with a slash', { author: 'a/b' }],
    ['an empty search', { search: '   ' }],
    ['a search over 100 characters', { search: 'x'.repeat(101) }],
  ])('refuses %s before any request', async (_name, query) => {
    const { baseUrl, seen } = await serve(byTag({}));

    const error = await failureOf(makeHfClient({ baseUrl }).listGguf(query));

    expect(error.code).toBe('INVALID_INPUT');
    expect(seen).toHaveLength(0);
  });

  it('fails the list when a call fails', async () => {
    const { baseUrl } = await serve((_request, response) => {
      response.writeHead(500).end();
    });

    const error = await failureOf(makeHfClient({ baseUrl }).listGguf({ author: 'owner' }));

    expect(error.details).toEqual({ reason: 'http', status: 500 });
  });
});

describe('repo of a GGUF repo', () => {
  it('carries the sizes, hashes, gguf facts and base model', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, {
        id: 'ignored/by-caller',
        sha: SHA,
        gguf: { architecture: 'qwen35', context_length: 40_960, total: 4_000_000_000 },
        cardData: { base_model: 'Qwen/Qwen3.5-4B' },
        siblings: [
          {
            rfilename: 'Qwen3.5-4B-Q6_K.gguf',
            size: 3_500_000_000,
            lfs: { oid: HASH, size: 3_500_000_000 },
          },
          { rfilename: 'mmproj-F16.gguf', lfs: { sha256: HASH.toUpperCase(), size: 672_423_616 } },
        ],
      });
    });

    const repo = await makeHfClient({ baseUrl }).repo('unsloth/Qwen3.5-4B-GGUF');

    expect(seen[0]?.url).toBe('/api/models/unsloth/Qwen3.5-4B-GGUF?blobs=true');
    expect(repo).toMatchObject({
      id: 'unsloth/Qwen3.5-4B-GGUF',
      sha: SHA,
      gguf: { architecture: 'qwen35', contextLength: 40_960, totalParams: 4_000_000_000 },
      baseModel: 'Qwen/Qwen3.5-4B',
      siblings: [
        { path: 'Qwen3.5-4B-Q6_K.gguf', bytes: 3_500_000_000, sha256: HASH },
        { path: 'mmproj-F16.gguf', bytes: 672_423_616, sha256: HASH },
      ],
    });
  });
});

/** Serves `file` honouring `Range` as a CDN does; a start past the end is a 416. */
const serveRange = (file: Buffer, request: IncomingMessage, response: ServerResponse): void => {
  const match = /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? '');
  if (match === null) {
    response.writeHead(200).end(file);
    return;
  }
  const start = Number(match[1]);
  if (start >= file.length) {
    response.writeHead(416).end();
    return;
  }
  const end = Math.min(Number(match[2]), file.length - 1);
  response.writeHead(206, {
    'content-range': `bytes ${String(start)}-${String(end)}/${String(file.length)}`,
  });
  response.end(file.subarray(start, end + 1));
};

describe('rangeBytes', () => {
  const FILE = Buffer.from(Array.from({ length: 300 }, (_, index) => index % 251));

  it('reads bytes from..to of a file at a commit by Range', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      serveRange(FILE, request, response);
    });

    const bytes = await makeHfClient({ baseUrl }).rangeBytes(
      'alice/m-GGUF',
      SHA,
      'sub/m Q4.gguf',
      10,
      29,
    );

    expect(seen[0]?.url).toBe(`/alice/m-GGUF/resolve/${SHA}/sub/m%20Q4.gguf`);
    expect(seen[0]?.headers.range).toBe('bytes=10-29');
    expect([...bytes]).toEqual([...FILE.subarray(10, 30)]);
  });

  it('gives fewer bytes when the file ends inside the range', async () => {
    const { baseUrl } = await serve((request, response) => {
      serveRange(FILE, request, response);
    });

    const bytes = await makeHfClient({ baseUrl }).rangeBytes(
      'alice/m-GGUF',
      SHA,
      'm.gguf',
      0,
      65_535,
    );

    expect(bytes).toHaveLength(300);
  });

  it('slices a 200 answer from a server that ignores Range', async () => {
    const { baseUrl } = await serve((_request, response) => {
      response.writeHead(200).end(FILE);
    });

    const bytes = await makeHfClient({ baseUrl }).rangeBytes(
      'alice/m-GGUF',
      SHA,
      'm.gguf',
      100,
      109,
    );

    expect([...bytes]).toEqual([...FILE.subarray(100, 110)]);
  });

  it('answers a start past the end as format, and a gated file as gated', async () => {
    const { baseUrl } = await serve((request, response) => {
      if (request.url?.includes('/secret/') === true) {
        response.writeHead(403).end();
      } else {
        serveRange(FILE, request, response);
      }
    });
    const client = makeHfClient({ baseUrl });

    const past = await failureOf(client.rangeBytes('alice/m-GGUF', SHA, 'm.gguf', 1000, 1999));
    const gated = await failureOf(client.rangeBytes('secret/m-GGUF', SHA, 'm.gguf', 0, 9));

    expect(past.details?.reason).toBe('format');
    expect(gated.details?.reason).toBe('gated');
  });

  it.each([
    ['a negative start', 'm.gguf', -1, 5],
    ['an end before the start', 'm.gguf', 9, 5],
    ['a fraction', 'm.gguf', 0, 1.5],
    ['a dot segment in the path', 'a/../b.gguf', 0, 5],
  ])('refuses %s before any request', async (_name, path, from, to) => {
    const { baseUrl, seen } = await serve((request, response) => {
      serveRange(FILE, request, response);
    });

    const error = await failureOf(
      makeHfClient({ baseUrl }).rangeBytes('alice/m-GGUF', SHA, path, from, to),
    );

    expect(error.code).toBe('INVALID_INPUT');
    expect(seen).toHaveLength(0);
  });

  it('refuses a range over 8 MiB as too large before any request', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      serveRange(FILE, request, response);
    });

    const error = await failureOf(
      makeHfClient({ baseUrl }).rangeBytes('alice/m-GGUF', SHA, 'm.gguf', 0, 8 * 1024 * 1024),
    );

    expect(error.details?.reason).toBe('too-large');
    expect(seen).toHaveLength(0);
  });
});
