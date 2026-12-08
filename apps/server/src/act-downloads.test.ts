/**
 * The acts' files on the download chain, with the addresses the engine's file lists really hold: a wheel at PyPI's content-addressed
 * path and one at the PyTorch wheel host (its `+` written `%2B`). No pin rule of the catalogs stands in the way of an act's file; the
 * chain holds each to its sha256 and size.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeFixedClock, makeMemoryEventBus } from '@onart/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeActDownloads } from './act-downloads.ts';
import { buildDownloadChain } from './download-space.ts';

import type { ActFile } from '@onart/core';
import type { Logger } from 'pino';

const PYPI =
  'https://files.pythonhosted.org/packages/d9/b7/76175c7cb4eb73d91ad63c34e29fc4f77c9386bba4a65b53ba8e05ee3c39/aiohttp-3.13.3-cp312-cp312-win_amd64.whl';
const PYTORCH =
  'https://download-r2.pytorch.org/whl/cu126/torch-2.10.0%2Bcu126-cp312-cp312-win_amd64.whl';
const WHEELS: Readonly<Record<string, string>> = {
  [PYPI]: 'the wheel of a package at pypi',
  [PYTORCH]: 'the wheel of torch at the pytorch host',
};

const log = { warn: () => undefined, error: () => undefined } as unknown as Logger;

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'act-downloads-'));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** An act's file at `url`, as the engine's file list names a package: pinned by the hash and size of `text`. */
const wheel = (url: string, text: string, name: string): ActFile => ({
  kind: 'engine',
  label: { what: 'packages', build: 'cu126' },
  url,
  sha256: sha256(text),
  bytes: Buffer.byteLength(text),
  name,
  owner: 'packages-cu126',
});

/** The acts' files over a chain whose network serves `WHEELS`, and nothing else. */
const acts = () => {
  const chain = buildDownloadChain({
    fetch: (input) => {
      const url = input instanceof Request ? input.url : String(input);
      const text = WHEELS[url];
      return Promise.resolve(
        text === undefined
          ? new Response('not found', { status: 404 })
          : new Response(Buffer.from(text), { status: 200 }),
      );
    },
    maxAttempts: 1,
    retryBaseMs: 1,
  });
  const bus = makeMemoryEventBus(makeFixedClock('2026-01-01T00:00:00Z'));
  const downloads = makeActDownloads({ chain, bus, log });
  return { files: downloads.files };
};

describe('the acts’ files at the engine’s real wheel addresses', () => {
  it('lands a PyPI wheel and a PyTorch wheel in the work folder, each as its list pins it', async () => {
    const { files } = acts();

    const landed = await files.fetch({
      files: [
        wheel(PYPI, WHEELS[PYPI] ?? '', 'aiohttp-3.13.3-cp312-cp312-win_amd64.whl'),
        wheel(PYTORCH, WHEELS[PYTORCH] ?? '', 'torch-2.10.0+cu126-cp312-cp312-win_amd64.whl'),
      ],
      folder,
    });

    expect(landed.map((one) => readFileSync(one.path, 'utf8'))).toEqual([
      WHEELS[PYPI],
      WHEELS[PYTORCH],
    ]);
  });

  it('refuses a wheel whose bytes are not the pinned sha256, and keeps no file of it', async () => {
    const { files } = acts();
    const pinned = wheel(PYPI, 'the wheel the list pinned', 'aiohttp.whl');

    await expect(
      files.fetch({
        files: [{ ...pinned, bytes: Buffer.byteLength(WHEELS[PYPI] ?? '') }],
        folder,
        discard: true,
      }),
    ).rejects.toMatchObject({ details: { reason: 'integrity' } });

    expect(existsSync(join(folder, 'aiohttp.whl'))).toBe(false);
    expect(existsSync(join(folder, 'aiohttp.whl.part'))).toBe(false);
  });
});

describe('an act asked again right after its cancel', () => {
  it('lands the file: the cut fetch’s end and its .part cleanup never reach the new one', async () => {
    const text = 'the installer of the next version';
    let calls = 0;
    let unwind: () => void = () => undefined;
    const unwound = new Promise<void>((resolve) => {
      unwind = resolve;
    });
    const chain = buildDownloadChain({
      fetch: (_input, init) => {
        calls += 1;
        if (calls > 1) return Promise.resolve(new Response(Buffer.from(text), { status: 200 }));
        // the first request sends a few bytes, then hangs; its abort ends it only once the test lets it (a slow unwind)
        const signal = init?.signal ?? undefined;
        const body = new ReadableStream<Uint8Array>({
          start: (controller) => {
            controller.enqueue(Buffer.from(text.slice(0, 5)));
            signal?.addEventListener('abort', () => {
              void unwound.then(() => {
                controller.error(signal.reason);
              });
            });
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      },
      maxAttempts: 1,
      retryBaseMs: 1,
    });
    const bus = makeMemoryEventBus(makeFixedClock('2026-01-01T00:00:00Z'));
    const running = new Promise<void>((resolve) => {
      bus.subscribe((event) => {
        if (event.type === 'update.download' && event.data.state === 'downloading') resolve();
      });
    });
    const { files } = makeActDownloads({ chain, bus, log });
    const installer: ActFile = {
      kind: 'update',
      label: { what: 'installer', version: '9.9.9' },
      url: 'https://api.github.com/repos/o/r/releases/assets/1',
      sha256: sha256(text),
      bytes: Buffer.byteLength(text),
      name: 'Onart-9.9.9.exe',
      owner: '9.9.9',
    };
    const first = new AbortController();
    const cut = files.fetch({ files: [installer], folder, signal: first.signal, discard: true });
    await running;
    first.abort();
    // the act's state is idle at once, so the next apply can come before the cut fetch has ended
    const again = files.fetch({ files: [installer], folder, discard: true });
    // the second ask settles in (its folder made, its file asked for) before the cut download has unwound
    for (let turn = 0; turn < 20; turn += 1) await new Promise(setImmediate);
    unwind();

    await expect(cut).rejects.toMatchObject({ code: 'CANCELLED' });
    const landed = await again;
    expect(readFileSync(landed[0]?.path ?? '', 'utf8')).toBe(text);
  });
});
