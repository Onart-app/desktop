import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeCutAfterRead } from './cut-after-read.ts';
import { makeModelDownloader } from './model-downloader.ts';

import type { DiskProbe, DownloadProgress, DownloadSource } from '@onart/core';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

const CONTENT = randomBytes(300_000);
const SHA = createHash('sha256').update(CONTENT).digest('hex');
const NAME = 'model.safetensors';

/** How the fake CDN misbehaves; each knob applies to the requests that match. */
interface Script {
  /** Serve a 200 with the whole body even when Range was asked. */
  ignoreRange?: boolean;
  /** The first N CDN requests send this many bytes, then drop the connection. */
  cutAfter?: { bytes: number; times: number };
  /** The first N signed links answer 403 (expired). */
  expiredLinks?: number;
  /** Send the body slowly until the client leaves. */
  slow?: boolean;
  /** Serve other bytes of the same size. */
  wrongBytes?: boolean;
  status?: number;
}

interface Seen {
  url: string;
  range: string | undefined;
}

let server: Server;
let root: string;
let dir: string;
let seen: Seen[];
let script: Script;
let cuts: number;
let tokens: number;
/** Drops the request in flight once the downloader has read what the server sent. */
const drops = makeCutAfterRead();

const RANGE = /^bytes=(\d+)-$/;

/** The body (or its tail from a Range start) with the right status and headers. */
const send = (request: IncomingMessage, response: ServerResponse, body: Buffer): void => {
  const range = RANGE.exec(request.headers.range ?? '');
  const ranged = range !== null && script.ignoreRange !== true;
  const start = ranged ? Number(range[1]) : 0;
  const cut = script.cutAfter !== undefined && cuts < script.cutAfter.times;
  response.writeHead(ranged ? 206 : 200, {
    'content-length': body.length - start,
    ...(ranged
      ? {
          'content-range': `bytes ${String(start)}-${String(body.length - 1)}/${String(body.length)}`,
        }
      : {}),
  });
  if (script.slow === true) {
    const timer = setInterval(() => response.write(Buffer.alloc(1000)), 20);
    response.on('close', () => {
      clearInterval(timer);
    });
  } else if (cut && script.cutAfter !== undefined) {
    cuts += 1;
    // the connection goes when the downloader has read these bytes (`observed`), not after a pause: a drop the client
    // has not read up to takes the bytes with it, and a client under load had read none of them
    response.write(body.subarray(start, start + script.cutAfter.bytes));
    drops.owe(script.cutAfter.bytes, () => {
      response.destroy();
    });
  } else {
    response.end(body.subarray(start));
  }
};

const handler = (request: IncomingMessage, response: ServerResponse): void => {
  const url = request.url ?? '';
  seen.push({ url, range: request.headers.range });
  if (url.startsWith('/resolve/')) {
    if (script.status !== undefined) {
      response.writeHead(script.status).end();
      return;
    }
    tokens += 1;
    response.writeHead(302, { location: `/cdn/${String(tokens)}/${NAME}` }).end();
    return;
  }
  if (Number(url.split('/')[2]) <= (script.expiredLinks ?? 0)) {
    response.writeHead(403).end('expired');
    return;
  }
  send(request, response, script.wrongBytes === true ? Buffer.alloc(CONTENT.length, 7) : CONTENT);
};

beforeEach(async () => {
  seen = [];
  script = {};
  cuts = 0;
  tokens = 0;
  drops.forget();
  root = mkdtempSync(join(tmpdir(), '6.5c-dl-'));
  dir = join(root, 'vae');
  server = createServer(handler);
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

const source = (overrides: Partial<DownloadSource> = {}): DownloadSource => ({
  url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/resolve/${NAME}`,
  bytes: CONTENT.length,
  sha256: SHA,
  folder: 'vae',
  ...overrides,
});

const roomy: DiskProbe = {
  usage: () => Promise.resolve({ freeBytes: 10 * 1024 ** 3, totalBytes: 20 * 1024 ** 3 }),
};

const delays: number[] = [];
const downloader = (extra: Partial<Parameters<typeof makeModelDownloader>[0]> = {}) => {
  delays.length = 0;
  return makeModelDownloader({
    disk: roomy,
    fetch: drops.fetch,
    sleep: (ms) => {
      delays.push(ms);
      return Promise.resolve();
    },
    ...extra,
  });
};

const partPath = join('vae', `${NAME}.part`);
const files = (): string[] => (existsSync(dir) ? readdirSync(dir) : []);

const rejection = async (promise: Promise<unknown>): Promise<AppError> => {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

describe('makeModelDownloader', () => {
  it('downloads a file through a redirect and installs it, reporting progress', async () => {
    const progress: DownloadProgress[] = [];
    const result = await downloader().download({
      source: source(),
      root,
      onProgress: (one) => progress.push(one),
    });

    expect(result).toMatchObject({ path: join(dir, NAME), bytes: CONTENT.length, sha256: SHA });
    expect(result.resumedFrom).toBe(0);
    expect(readFileSync(join(dir, NAME)).equals(CONTENT)).toBe(true);
    expect(files()).toEqual([NAME]);
    expect(progress.at(-1)).toEqual({
      received: CONTENT.length,
      total: CONTENT.length,
      percent: 100,
    });
    expect(progress.length).toBeLessThanOrEqual(101 + 4);
    expect(seen.map((one) => one.range)).toEqual([undefined, undefined]);
  });

  it('resumes a cut-off download with Range from the .part and gets the same bytes', async () => {
    script = { cutAfter: { bytes: 100_000, times: 1 } };
    const error = await rejection(
      downloader({ maxAttempts: 1 }).download({ source: source(), root }),
    );
    expect(error.details).toMatchObject({ reason: 'network' });
    const kept = statSync(join(root, partPath)).size;
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(CONTENT.length);
    expect(existsSync(join(dir, NAME))).toBe(false);

    const result = await downloader().download({ source: source(), root });

    expect(result.resumedFrom).toBe(kept);
    expect(seen.filter((one) => one.url.startsWith('/cdn/')).at(-1)?.range).toBe(
      `bytes=${String(kept)}-`,
    );
    expect(readFileSync(join(dir, NAME)).equals(CONTENT)).toBe(true);
    expect(files()).toEqual([NAME]);
  });

  it('resumes by itself after a dropped connection, asking the pinned URL again', async () => {
    script = { cutAfter: { bytes: 120_000, times: 2 } };
    const result = await downloader().download({ source: source(), root });

    expect(result.bytes).toBe(CONTENT.length);
    expect(result.resumedFrom).toBe(0);
    expect(readFileSync(join(dir, NAME)).equals(CONTENT)).toBe(true);
    expect(seen.filter((one) => one.url.startsWith('/resolve/'))).toHaveLength(3);
    expect(delays).toEqual([1000, 1000]); // each attempt moved forward: the backoff starts over
  });

  it('does not count drops that each made progress against maxAttempts', async () => {
    script = { cutAfter: { bytes: 50_000, times: 5 } };
    const result = await downloader({ maxAttempts: 2 }).download({ source: source(), root });

    expect(result.bytes).toBe(CONTENT.length);
    expect(readFileSync(join(dir, NAME)).equals(CONTENT)).toBe(true);
  });

  it('starts over when the server ignores Range and answers 200', async () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(root, partPath), CONTENT.subarray(0, 50_000));
    script = { ignoreRange: true };

    const result = await downloader().download({ source: source(), root });

    expect(result.resumedFrom).toBe(0);
    expect(seen.some((one) => one.range === 'bytes=50000-')).toBe(true);
    expect(readFileSync(join(dir, NAME)).equals(CONTENT)).toBe(true);
    expect(files()).toEqual([NAME]);
  });

  it('re-resolves an expired redirect from the pinned URL', async () => {
    script = { expiredLinks: 2 };

    const result = await downloader().download({ source: source(), root });

    expect(result.bytes).toBe(CONTENT.length);
    expect(seen.filter((one) => one.url.startsWith('/resolve/'))).toHaveLength(3);
    expect(seen.filter((one) => one.url.startsWith('/cdn/')).map((one) => one.url)).toEqual([
      `/cdn/1/${NAME}`,
      `/cdn/2/${NAME}`,
      `/cdn/3/${NAME}`,
    ]);
    expect(readFileSync(join(dir, NAME)).equals(CONTENT)).toBe(true);
  });

  it('gives up after maxAttempts on a link that stays expired and keeps the .part clean', async () => {
    script = { expiredLinks: 99 };
    const error = await rejection(
      downloader({ maxAttempts: 3 }).download({ source: source(), root }),
    );

    expect(error.code).toBe('INTERNAL');
    expect(error.details).toMatchObject({ reason: 'http', status: 403, attempts: 3 });
    expect(files()).toEqual([]);
  });

  it('refuses a wrong sha256: nothing installed, the .part deleted and the folder it made removed', async () => {
    script = { wrongBytes: true };
    const error = await rejection(downloader().download({ source: source(), root }));

    expect(error.details).toMatchObject({ reason: 'integrity', expectedSha256: SHA });
    expect(files()).toEqual([]);
    expect(existsSync(dir)).toBe(false);
  });

  it('deletes a .part that is larger than the pinned size and downloads again', async () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(root, partPath), Buffer.alloc(CONTENT.length + 10));

    const result = await downloader().download({ source: source(), root });

    expect(result.resumedFrom).toBe(0);
    expect(readFileSync(join(dir, NAME)).equals(CONTENT)).toBe(true);
  });

  it('verifies and installs a .part that already holds every byte without a request', async () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(root, partPath), CONTENT);

    const result = await downloader().download({ source: source(), root });

    expect(result.resumedFrom).toBe(CONTENT.length);
    expect(seen).toEqual([]);
    expect(files()).toEqual([NAME]);
  });

  it('refuses low disk before any byte and creates no .part', async () => {
    const tight: DiskProbe = {
      usage: () => Promise.resolve({ freeBytes: CONTENT.length - 1, totalBytes: 1e9 }),
    };
    const error = await rejection(downloader({ disk: tight }).download({ source: source(), root }));

    expect(error.code).toBe('CONFLICT');
    expect(error.details).toMatchObject({ reason: 'low-disk', needBytes: CONTENT.length });
    expect(seen).toEqual([]);
    expect(files()).toEqual([]);
  });

  it('counts only the bytes still to come against the free space of a resume', async () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(root, partPath), CONTENT.subarray(0, 200_000));
    const tight: DiskProbe = {
      usage: () => Promise.resolve({ freeBytes: 100_000, totalBytes: 1e9 }),
    };

    const result = await downloader({ disk: tight }).download({ source: source(), root });

    expect(result.resumedFrom).toBe(200_000);
  });

  it('keeps the .part on cancel and stops within two seconds', async () => {
    script = { slow: true };
    const controller = new AbortController();
    const started = Date.now();
    let aborted = 0;
    const run = downloader().download({
      source: source(),
      root,
      signal: controller.signal,
      onProgress: (one) => {
        if (one.received > 3000 && aborted === 0) {
          aborted = Date.now();
          controller.abort();
        }
      },
    });
    const error = await rejection(run);

    expect(error.code).toBe('CANCELLED');
    expect(aborted).toBeGreaterThan(started);
    expect(Date.now() - aborted).toBeLessThan(2000);
    expect(statSync(join(root, partPath)).size).toBeGreaterThan(0);
    expect(existsSync(join(dir, NAME))).toBe(false);
  });

  it('is cancelled at once by a signal that is already aborted, touching nothing', async () => {
    const error = await rejection(
      downloader().download({ source: source(), root, signal: AbortSignal.abort() }),
    );

    expect(error.code).toBe('CANCELLED');
    expect(seen).toEqual([]);
    expect(files()).toEqual([]);
  });

  it('never overwrites: an installed file is CONFLICT and untouched', async () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, NAME), 'mine');
    const error = await rejection(downloader().download({ source: source(), root }));

    expect(error.code).toBe('CONFLICT');
    expect(error.details).toMatchObject({ reason: 'exists' });
    expect(readFileSync(join(dir, NAME), 'utf8')).toBe('mine');
    expect(seen).toEqual([]);
  });

  it('reads only a missing target as absent: a target it cannot stat stops the install', async () => {
    // a path the OS cannot look up says nothing about the file, so nothing is downloaded over it
    const error = await rejection(
      downloader().download({ source: source(), root: join(root, 'bad\0root') }),
    );

    expect(error.code).toBe('INTERNAL');
    expect(seen).toEqual([]);
  });

  it('retries the rename on EBUSY and EPERM, then installs', async () => {
    const codes = ['EBUSY', 'EPERM'];
    const { rename } = await import('node:fs/promises');
    const result = await downloader({
      rename: (from, to) => {
        const code = codes.shift();
        return code === undefined
          ? rename(from, to)
          : Promise.reject(Object.assign(new Error(`${code}: scanned`), { code }));
      },
    }).download({ source: source(), root });

    expect(result.path).toBe(join(dir, NAME));
    expect(delays).toEqual([150, 300]);
    expect(files()).toEqual([NAME]);
  });

  it('fails on a rename error that is not a lock, keeping the verified .part', async () => {
    const error = await rejection(
      downloader({
        rename: () => Promise.reject(Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' })),
      }).download({ source: source(), root }),
    );

    expect(error.details).toMatchObject({ reason: 'io', code: 'ENOSPC' });
    expect(existsSync(join(root, partPath))).toBe(true);
  });

  it('reports a missing file as NOT_FOUND without retrying', async () => {
    script = { status: 404 };
    const error = await rejection(downloader().download({ source: source(), root }));

    expect(error.code).toBe('NOT_FOUND');
    expect(seen).toHaveLength(1);
  });

  it('refuses a source whose upstream length differs from the pin', async () => {
    const error = await rejection(
      downloader().download({ source: source({ bytes: CONTENT.length + 1 }), root }),
    );

    expect(error.details).toMatchObject({ reason: 'integrity', actualBytes: CONTENT.length });
    expect(files()).toEqual([]);
  });

  it('stops the real backoff sleep within two seconds of an abort', async () => {
    script = { expiredLinks: 99 };
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort();
    }, 100);
    const started = Date.now();
    const error = await rejection(
      makeModelDownloader({ disk: roomy, retryBaseMs: 10_000 }).download({
        source: source(),
        root,
        signal: controller.signal,
      }),
    );

    expect(error.code).toBe('CANCELLED');
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('deletes its own .part when the target shows up during the download', async () => {
    const appears: DiskProbe = {
      usage: () => {
        writeFileSync(join(dir, NAME), 'mine');
        return roomy.usage(dir);
      },
    };
    mkdirSync(dir, { recursive: true });
    const error = await rejection(
      downloader({ disk: appears }).download({ source: source(), root }),
    );

    expect(error.code).toBe('CONFLICT');
    expect(files()).toEqual([NAME]);
    expect(readFileSync(join(dir, NAME), 'utf8')).toBe('mine');
  });

  it('reports a .part that cannot be opened as a final io failure, without retrying', async () => {
    mkdirSync(join(root, partPath), { recursive: true });
    const error = await rejection(downloader().download({ source: source(), root }));

    expect(error.details).toMatchObject({ reason: 'io' });
    expect(delays).toEqual([]);
  });

  it('refuses a file name that would leave the root', async () => {
    const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/resolve/..%5C..%5Cx.dll`;
    const error = await rejection(downloader().download({ source: source({ url }), root }));

    expect(error.details).toMatchObject({ reason: 'io' });
    expect(seen).toEqual([]);
  });
});
