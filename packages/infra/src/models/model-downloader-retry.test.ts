import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeModelDownloader } from './model-downloader.ts';
import { makeNodeFetch } from './node-fetch.ts';

import type { DiskProbe, DownloadSource } from '@onart/core';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

const BODY = randomBytes(5000);
const SHA = createHash('sha256').update(BODY).digest('hex');
const NAME = 'model.safetensors';
/** The silence after which the test's `fetch` gives a connection up. */
const IDLE_MS = 150;

/** What the server does with a request; `n` counts them from 1. */
type Reply = (request: IncomingMessage, response: ServerResponse, n: number) => void;

/** The whole file, or its tail when the request asks for a range. */
const whole: Reply = (request, response) => {
  const range = /^bytes=(\d+)-$/.exec(request.headers.range ?? '');
  const start = range === null ? 0 : Number(range[1]);
  response.writeHead(range === null ? 200 : 206, {
    'content-length': BODY.length - start,
    ...(range !== null && {
      'content-range': `bytes ${String(start)}-${String(BODY.length - 1)}/${String(BODY.length)}`,
    }),
  });
  response.end(BODY.subarray(start));
};

let server: Server;
let root: string;
let reply: Reply;
let delays: number[];
let requests: (string | undefined)[];
let auths: (string | undefined)[];

beforeEach(async () => {
  delays = [];
  requests = [];
  auths = [];
  root = mkdtempSync(join(tmpdir(), 'dl-retry-'));
  server = createServer((request, response) => {
    requests.push(request.headers.range);
    auths.push(request.headers.authorization);
    reply(request, response, requests.length);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

const source = (): DownloadSource => ({
  url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/${NAME}`,
  bytes: BODY.length,
  sha256: SHA,
  folder: 'vae',
});

const roomy: DiskProbe = {
  usage: () => Promise.resolve({ freeBytes: 10 * 1024 ** 3, totalBytes: 20 * 1024 ** 3 }),
};

const downloader = (extra: Partial<Parameters<typeof makeModelDownloader>[0]> = {}) =>
  makeModelDownloader({
    disk: roomy,
    sleep: (ms) => {
      delays.push(ms);
      return Promise.resolve();
    },
    ...extra,
  });

const installed = (): boolean => readFileSync(join(root, 'vae', NAME)).equals(BODY);

describe('how long a download keeps trying', () => {
  it('keeps retrying for minutes, not seconds, with the delay capped at a minute', async () => {
    reply = (_request, response) => {
      response.writeHead(503).end();
    };

    await expect(downloader().download({ source: source(), root })).rejects.toMatchObject({
      code: 'INTERNAL',
      details: { reason: 'http', status: 503, attempts: 12 },
    });

    expect(delays.slice(0, 4)).toEqual([1000, 2000, 4000, 8000]);
    expect(Math.max(...delays)).toBe(60_000);
    expect(delays.reduce((sum, ms) => sum + ms, 0)).toBeGreaterThanOrEqual(5 * 60_000);
  });

  it('waits at least as long as the server asked with Retry-After', async () => {
    reply = (request, response, n) => {
      if (n > 2) {
        whole(request, response, n);
        return;
      }
      response.writeHead(429, { 'retry-after': '90' }).end();
    };

    const result = await downloader().download({ source: source(), root });

    expect(result.bytes).toBe(BODY.length);
    expect(delays).toEqual([90_000, 90_000]);
    expect(installed()).toBe(true);
  });
});

describe('a connection that goes silent', () => {
  it('is given up after the answer began, and the bytes that came are resumed', async () => {
    reply = (request, response, n) => {
      if (n > 1) {
        whole(request, response, n);
        return;
      }
      response.writeHead(200, { 'content-length': BODY.length });
      response.write(BODY.subarray(0, 2000)); // and then nothing, with the connection open
    };

    const result = await downloader({ fetch: makeNodeFetch(IDLE_MS) }).download({
      source: source(),
      root,
    });

    expect(result.bytes).toBe(BODY.length);
    expect(requests).toEqual([undefined, 'bytes=2000-']);
    expect(installed()).toBe(true);
  });

  it('is given up when it never answers, and asked again', async () => {
    reply = (request, response, n) => {
      if (n > 1) {
        whole(request, response, n);
      } // the first request gets no answer at all
    };

    const result = await downloader({ fetch: makeNodeFetch(IDLE_MS) }).download({
      source: source(),
      root,
    });

    expect(result.bytes).toBe(BODY.length);
    expect(requests).toHaveLength(2);
    expect(installed()).toBe(true);
  });
});

describe('a file its host gives only a git blob id for', () => {
  /** What git calls the file: the sha1 of `blob <size>`, a NUL and its bytes. */
  const blobOf = (bytes: Buffer): string =>
    createHash('sha1')
      .update(`blob ${String(bytes.length)}${String.fromCharCode(0)}`)
      .update(bytes)
      .digest('hex');
  const named = (gitBlob: string): DownloadSource => ({ ...source(), sha256: undefined, gitBlob });

  it('is checked by that id across a resume, and the sha256 it read is reported', async () => {
    reply = (request, response, n) => {
      if (n > 1) {
        whole(request, response, n);
        return;
      }
      response.writeHead(200, { 'content-length': BODY.length });
      response.write(BODY.subarray(0, 2000)); // and then nothing, with the connection open
    };

    const result = await downloader({ fetch: makeNodeFetch(IDLE_MS) }).download({
      source: named(blobOf(BODY)),
      root,
    });

    expect(requests).toEqual([undefined, 'bytes=2000-']);
    expect(result.sha256).toBe(SHA);
    expect(installed()).toBe(true);
  });

  it('is refused when the id differs: nothing is installed', async () => {
    reply = whole;

    await expect(
      downloader().download({ source: named('f'.repeat(40)), root }),
    ).rejects.toMatchObject({
      details: { reason: 'integrity' },
    });

    expect(existsSync(join(root, 'vae', NAME))).toBe(false);
  });
});

describe('a key for the source', () => {
  const keyed = { authorize: () => 'Bearer secret-token' };

  it('goes on the first request only: a redirect to another origin never carries it', async () => {
    reply = (request, response) => {
      const port = (server.address() as AddressInfo).port;
      if (request.url === `/${NAME}`) {
        response.writeHead(307, { location: `http://localhost:${String(port)}/cdn/${NAME}` }).end();
        return;
      }
      whole(request, response, 1);
    };

    const result = await downloader(keyed).download({ source: source(), root });

    expect(result.bytes).toBe(BODY.length);
    expect(auths).toEqual(['Bearer secret-token', undefined]);
    expect(installed()).toBe(true);
  });

  it('is refused at once as `denied`, with the source’s own words, when the source itself turns the key down', async () => {
    reply = (_request, response) => {
      response.writeHead(403, { 'x-error-message': 'Access to model acme/x is restricted' }).end();
    };

    await expect(downloader(keyed).download({ source: source(), root })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'denied', status: 403, message: 'Access to model acme/x is restricted' },
    });

    expect(auths).toHaveLength(1);
    expect(delays).toEqual([]);
    expect(existsSync(join(root, 'vae', NAME))).toBe(false);
  });
});

describe('a source that wants a key none is stored for', () => {
  /** A pinned URL on `host`, its requests answered by the test's server. */
  const hosted = (host: string): { source: DownloadSource; fetch: typeof fetch } => {
    const local = source();
    const url = `https://${host}/${NAME}`;
    return {
      source: { ...local, url },
      fetch: (input, init) =>
        fetch(
          (input instanceof Request ? input.url : input.toString()).replace(url, local.url),
          init,
        ),
    };
  };

  it.each([
    ['civitai.com', 401],
    ['civitai.com', 403],
    ['huggingface.co', 401],
  ])(
    'is refused at once as `gated` when %s itself answers %i to the request that carried no key',
    async (host, status) => {
      reply = (_request, response) => {
        response.writeHead(status).end();
      };
      const { source: pinned, fetch: routed } = hosted(host);

      await expect(
        downloader({ fetch: routed }).download({ source: pinned, root }),
      ).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'gated', status },
      });

      expect(auths).toEqual([undefined]);
      expect(delays).toEqual([]);
      expect(existsSync(join(root, 'vae', NAME))).toBe(false);
    },
  );

  it.each([
    ['huggingface.co', 403],
    ['example.com', 403],
  ])('retries a 403 that %s answers without a key: no key is its cause', async (host, status) => {
    reply = (_request, response, n) => {
      if (n === 1) {
        response.writeHead(status).end();
        return;
      }
      whole(_request, response, n);
    };
    const { source: pinned, fetch: routed } = hosted(host);

    const result = await downloader({ fetch: routed }).download({ source: pinned, root });

    expect(result.bytes).toBe(BODY.length);
    expect(delays).toHaveLength(1);
    expect(installed()).toBe(true);
  });
});
