import { describe, expect, it } from 'vitest';

import { BASE, failureOf, HASH, json, serve, SHA, stopServers } from './fake-hf.ts';

import { makeHfClient } from './hf-client.ts';
import { makePagedLister } from './hf-list.ts';

import type { Handler } from './fake-hf.ts';
import type { HfHttp } from './hf-http.ts';

/** Page `n` of an endless list: one repo, and a `Link` to page `n + 1`. */
const endlessPages: Handler = (request, response) => {
  const page = Number(new URL(request.url ?? '', 'http://x').searchParams.get('cursor') ?? '0');
  const next = `http://127.0.0.1:${String(request.socket.localPort)}/api/models?cursor=${String(page + 1)}`;
  json(response, 200, [{ id: `owner/repo-${String(page)}` }], { link: `<${next}>; rel="next"` });
};

/** A list of two pages, the second reached by a relative `Link`; `owner/a` is on both. */
const twoPages: Handler = (request, response) => {
  if (request.url?.includes('cursor=2') === true) {
    json(response, 200, [{ id: 'owner/a' }, { id: 'owner/b' }]);
  } else {
    json(response, 200, [{ id: 'owner/a' }], { link: '</api/models?cursor=2>; rel="next"' });
  }
};

describe('listAdapters', () => {
  it('asks for the base model, LoRAs and the expanded fields, and shapes the repos', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, [
        {
          id: 'alice/ink',
          author: 'alice',
          likes: 5,
          downloads: 99,
          lastModified: '2026-10-03T10:00:00.000Z',
          createdAt: '2026-09-01T10:00:00.000Z',
          tags: ['lora', 'nsfw'],
          gated: false,
          pipeline_tag: 'image-to-image',
          sha: SHA,
          cardData: {
            license: 'apache-2.0',
            license_link: 'https://example.com/license',
            instance_prompt: 'inkwash',
            widget: [
              {
                text: 'a cat',
                output: { url: 'https://huggingface.co/alice/ink/resolve/main/a.png' },
              },
            ],
          },
          siblings: [{ rfilename: 'ink.safetensors' }, { rfilename: 'images/a.png' }],
        },
      ]);
    });

    const { repos } = await makeHfClient({ baseUrl }).listAdapters(BASE);

    const asked = new URL(`${baseUrl}${seen[0]?.url ?? ''}`);
    const query = asked.searchParams;
    expect(asked.pathname).toBe('/api/models');
    expect(query.getAll('filter')).toEqual([`base_model:adapter:${BASE}`, 'lora']);
    expect(query.get('sort')).toBe('downloads');
    expect(query.get('limit')).toBe('100');
    expect(query.getAll('expand[]')).toEqual([
      'author',
      'likes',
      'downloads',
      'lastModified',
      'createdAt',
      'tags',
      'gated',
      'cardData',
      'siblings',
      'pipeline_tag',
      'sha',
    ]);
    expect(repos).toEqual([
      {
        id: 'alice/ink',
        author: 'alice',
        likes: 5,
        downloads: 99,
        createdAt: '2026-09-01T10:00:00.000Z',
        lastModified: '2026-10-03T10:00:00.000Z',
        tags: ['lora', 'nsfw'],
        gated: false,
        pipelineTag: 'image-to-image',
        license: 'apache-2.0',
        licenseLink: 'https://example.com/license',
        instancePrompt: 'inkwash',
        widget: [{ prompt: 'a cat', image: 'https://huggingface.co/alice/ink/resolve/main/a.png' }],
        siblings: [{ path: 'ink.safetensors' }, { path: 'images/a.png' }],
        sha: SHA,
      },
    ]);
  });

  it('searches LoRAs by a text, whatever their base model, and follows at most three pages', async () => {
    const { baseUrl, seen } = await serve(endlessPages);

    const { repos } = await makeHfClient({ baseUrl }).search(' FLUX.2 Dev ');

    const query = new URL(`${baseUrl}${seen[0]?.url ?? ''}`).searchParams;
    expect(query.getAll('filter')).toEqual(['lora']);
    expect(query.get('search')).toBe('FLUX.2 Dev');
    expect(seen).toHaveLength(3);
    expect(repos).toHaveLength(3);
    await expect(makeHfClient({ baseUrl }).search('  ')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('follows the Link header page by page and stops at ten pages', async () => {
    const { baseUrl, seen } = await serve(endlessPages);

    const { repos } = await makeHfClient({ baseUrl }).listAdapters(BASE);

    expect(seen).toHaveLength(10);
    expect(repos.map((repo) => repo.id)).toEqual(
      Array.from({ length: 10 }, (_, page) => `owner/repo-${String(page)}`),
    );
  });

  it('ends at the last page and lists a repo once', async () => {
    const { baseUrl, seen } = await serve(twoPages);

    const { repos } = await makeHfClient({ baseUrl }).listAdapters(BASE);

    expect(seen).toHaveLength(2);
    expect(repos.map((repo) => repo.id)).toEqual(['owner/a', 'owner/b']);
  });

  it('skips a broken item and keeps an odd field from hiding its repo', async () => {
    const { baseUrl } = await serve((_request, response) => {
      json(response, 200, [
        'nonsense',
        { id: 'no-slash' },
        { id: '../etc/passwd' },
        { author: 'x' },
        { id: 'owner/odd', likes: 'many', tags: 'lora', gated: 'manual', cardData: { widget: 7 } },
        {
          id: 'owner/fine',
          gated: false,
          siblings: [{ rfilename: 'f.safetensors', lfs: { oid: HASH, size: 12 } }, 4],
        },
      ]);
    });

    const { repos } = await makeHfClient({ baseUrl }).listAdapters(BASE);

    expect(repos.map((repo) => [repo.id, repo.gated, repo.likes, repo.author])).toEqual([
      ['owner/odd', true, 0, 'owner'],
      ['owner/fine', false, 0, 'owner'],
    ]);
    expect(repos[1]?.siblings).toEqual([
      { path: 'f.safetensors', bytes: 12, sha256: HASH.toLowerCase() },
    ]);
  });

  it('asks again without the sha field when Hugging Face refuses it, and remembers', async () => {
    const { baseUrl, seen } = await serve((request, response) => {
      const asked = new URL(request.url ?? '', 'http://x').searchParams.getAll('expand[]');
      if (asked.includes('sha')) {
        json(response, 400, { error: 'unknown expand' });
      } else {
        json(response, 200, [{ id: 'owner/a' }]);
      }
    });
    const client = makeHfClient({ baseUrl });

    expect((await client.listAdapters(BASE)).repos).toHaveLength(1);
    await client.listAdapters(BASE);

    expect(seen).toHaveLength(3);
  });

  it('refuses an answer that is not an array, and a base that is not a repo id', async () => {
    const { baseUrl } = await serve((_request, response) => {
      json(response, 200, { error: 'x' });
    });
    const client = makeHfClient({ baseUrl });

    expect((await failureOf(client.listAdapters(BASE))).details?.reason).toBe('format');
    expect((await failureOf(client.listAdapters('not a repo'))).code).toBe('INVALID_INPUT');
  });

  it('refuses a next page on another host', async () => {
    const { baseUrl } = await serve((_request, response) => {
      json(response, 200, [{ id: 'owner/a' }], {
        link: '<http://evil.invalid/api/models>; rel="next"',
      });
    });

    const error = await failureOf(makeHfClient({ baseUrl }).listAdapters(BASE));

    expect(error.details).toMatchObject({ reason: 'format', host: 'evil.invalid' });
  });
});

describe('rate limits and failures', () => {
  it('reads the RateLimit header into rate() and forgets a window that has reset', async () => {
    let now = 1_000_000;
    const { baseUrl } = await serve((_request, response) => {
      json(response, 200, [], { ratelimit: '"api";r=498;t=250, "resolvers";r=2999;t=100' });
    });
    const client = makeHfClient({ baseUrl, now: () => now });
    expect(client.rate()).toEqual({});

    await client.listAdapters(BASE);

    expect(client.rate()).toEqual({ remaining: 498, resetAt: 1_000_000 + 250_000 });
    now += 150_000;
    expect(client.rate()).toEqual({ remaining: 498, resetAt: 1_000_000 + 250_000 });
    now += 101_000;
    expect(client.rate()).toEqual({});
  });

  it('answers 429 as rate-limited with retryAt from the RateLimit window', async () => {
    const now = 5_000_000;
    const { baseUrl } = await serve((_request, response) => {
      json(response, 429, {}, { ratelimit: '"api";r=0;t=120' });
    });

    const error = await failureOf(makeHfClient({ baseUrl, now: () => now }).listAdapters(BASE));

    expect(error.details).toEqual({ reason: 'rate-limited', retryAt: now + 120_000 });
  });

  it('prefers Retry-After, as seconds or as a date', async () => {
    const now = Date.parse('2026-10-18T12:00:00.000Z');
    let header = '30';
    const { baseUrl } = await serve((_request, response) => {
      json(response, 429, {}, { 'retry-after': header, ratelimit: '"api";r=0;t=120' });
    });
    const client = makeHfClient({ baseUrl, now: () => now });

    expect((await failureOf(client.listAdapters(BASE))).details?.retryAt).toBe(now + 30_000);
    header = 'Sun, 18 Oct 2026 12:10:00 GMT';
    expect((await failureOf(client.listAdapters(BASE))).details?.retryAt).toBe(
      Date.parse('2026-10-18T12:10:00.000Z'),
    );
  });

  it('retries a minute later when a 429 names no time', async () => {
    const { baseUrl } = await serve((_request, response) => {
      json(response, 429, {});
    });

    const error = await failureOf(makeHfClient({ baseUrl, now: () => 10 }).listAdapters(BASE));

    expect(error.details?.retryAt).toBe(60_010);
  });

  it('answers a refused connection as offline', async () => {
    const { baseUrl } = await serve(() => undefined);
    await stopServers();

    const error = await failureOf(makeHfClient({ baseUrl }).listAdapters(BASE));

    expect(error.details?.reason).toBe('offline');
  });

  it('answers a server that never replies as offline after the timeout', async () => {
    const { baseUrl } = await serve(() => undefined);

    const error = await failureOf(makeHfClient({ baseUrl, timeoutMs: 80 }).listAdapters(BASE));

    expect(error.details).toMatchObject({ reason: 'offline', timeout: true });
  });

  it('answers the caller aborting as cancelled', async () => {
    const { baseUrl } = await serve(() => undefined);
    const controller = new AbortController();
    const call = makeHfClient({ baseUrl }).listAdapters(BASE, controller.signal);
    setTimeout(() => {
      controller.abort();
    }, 30);

    const error = await failureOf(call);

    expect(error.code).toBe('CANCELLED');
    expect(error.details?.reason).toBe('cancelled');
  });

  it('keeps the status of any other error', async () => {
    const { baseUrl } = await serve((_request, response) => {
      json(response, 503, {});
    });

    const error = await failureOf(makeHfClient({ baseUrl }).listAdapters(BASE));

    expect(error.details).toEqual({ reason: 'http', status: 503 });
  });

  it('sends the token to its own origin only', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, []);
    });

    await makeHfClient({ baseUrl, token: () => 'hf_secret' }).listAdapters(BASE);
    await makeHfClient({ baseUrl }).listAdapters(BASE);

    expect(seen[0]?.headers.authorization).toBe('Bearer hf_secret');
    expect(seen[1]?.headers.authorization).toBeUndefined();
  });
});

describe('repo', () => {
  it('asks with blobs and takes the sizes and sha256 from the LFS block', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, {
        id: 'Alice/Ink',
        author: 'alice',
        sha: SHA,
        likes: 3,
        downloads: 7,
        gated: false,
        tags: [],
        siblings: [
          {
            rfilename: 'ink.safetensors',
            size: 134,
            lfs: { sha256: HASH, size: 123_456, pointerSize: 134 },
          },
          { rfilename: 'README.md', size: 99 },
        ],
      });
    });

    const repo = await makeHfClient({ baseUrl }).repo('alice/ink');

    expect(seen[0]?.url).toBe('/api/models/alice/ink?blobs=true');
    expect(repo).toMatchObject({ id: 'alice/ink', sha: SHA });
    expect(repo.siblings).toEqual([
      { path: 'ink.safetensors', bytes: 123_456, sha256: HASH.toLowerCase() },
      { path: 'README.md', bytes: 99 },
    ]);
  });

  it('answers 401 and 403 as gated, 404 as http, a non-repo answer as format', async () => {
    let status = 401;
    let body: unknown = {};
    const { baseUrl } = await serve((_request, response) => {
      json(response, status, body);
    });
    const client = makeHfClient({ baseUrl });

    expect((await failureOf(client.repo('alice/ink'))).details?.reason).toBe('gated');
    status = 403;
    expect((await failureOf(client.repo('alice/ink'))).code).toBe('FORBIDDEN');
    status = 404;
    expect((await failureOf(client.repo('alice/ink'))).details).toEqual({
      reason: 'http',
      status: 404,
    });
    status = 200;
    body = [];
    expect((await failureOf(client.repo('alice/ink'))).details?.reason).toBe('format');
  });

  it('says whether a token was sent with a gated refusal, and carries Hugging Face’s own words only then', async () => {
    const { baseUrl } = await serve((_request, response) => {
      response.writeHead(403, {
        'content-type': 'application/json',
        'x-error-message': 'Access to model alice/ink is restricted',
      });
      response.end('{}');
    });

    const bare = await failureOf(makeHfClient({ baseUrl }).repo('alice/ink'));
    expect(bare.details).toEqual({ reason: 'gated', status: 403, keySent: false });

    const keyed = await failureOf(
      makeHfClient({ baseUrl, token: () => 'hf_secret' }).repo('alice/ink'),
    );
    expect(keyed.details).toMatchObject({
      reason: 'gated',
      keySent: true,
      message: 'Access to model alice/ink is restricted',
    });
    expect(JSON.stringify(keyed.details)).not.toContain('hf_secret');
  });

  it('refuses ids, revisions and paths that would build another URL', async () => {
    const { baseUrl, seen } = await serve((_request, response) => {
      json(response, 200, {});
    });
    const client = makeHfClient({ baseUrl });

    for (const bad of ['..', 'a/..', '../a', 'a/b/c', 'a b/c', '']) {
      expect((await failureOf(client.repo(bad))).code).toBe('INVALID_INPUT');
    }
    expect((await failureOf(client.readme('alice/ink', 'main'))).code).toBe('INVALID_INPUT');
    expect((await failureOf(client.header('alice/ink', SHA, '../x.safetensors'))).code).toBe(
      'INVALID_INPUT',
    );
    expect((await failureOf(client.header('alice/ink', SHA, 'a//x.safetensors'))).code).toBe(
      'INVALID_INPUT',
    );
    expect(seen).toHaveLength(0);
  });
});

describe('a long list', () => {
  it('gives each page its own run, so the timeout bounds one answer and not the whole list', async () => {
    let runs = 0;
    const pages = [
      Response.json([{ id: 'owner/a' }], {
        headers: { link: '</api/models?cursor=1>; rel="next"' },
      }),
      Response.json([{ id: 'owner/b' }], {
        headers: { link: '</api/models?cursor=2>; rel="next"' },
      }),
      Response.json([{ id: 'owner/c' }]),
    ];
    const http: HfHttp = {
      rate: () => ({}),
      run: (work) => {
        runs += 1;
        return work({
          get: () => Promise.resolve(pages.shift() ?? Response.json([])),
        });
      },
    };
    const list = makePagedLister(http, 'http://hub.test', {
      maxPages: 10,
      urlFor: () => 'http://hub.test/api/models',
      parse: (item) => item as { id: string },
    });

    const { repos } = await list(undefined);

    expect(repos.map((repo) => repo.id)).toEqual(['owner/a', 'owner/b', 'owner/c']);
    expect(runs).toBe(3);
  });
});
