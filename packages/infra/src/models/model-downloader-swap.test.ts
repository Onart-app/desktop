import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeModelDownloader } from './model-downloader.ts';

import type { ModelSource } from '@onart/contracts';
import type { DiskProbe, ModelDownloader } from '@onart/core';

// A newer revision of an installed file is fetched beside it (its `.part`) and swapped in once verified (`DownloadItem.makeRoom`).

const CONTENT = randomBytes(50_000);
const NAME = 'model.gguf';

let root: string;
let dir: string;
/** What the fake CDN answers: the right bytes, or other bytes of the same size. */
let wrong = false;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dl-swap-'));
  dir = join(root, 'llm');
  wrong = false;
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

const roomy: DiskProbe = {
  usage: () => Promise.resolve({ freeBytes: 10 * 1024 ** 3, totalBytes: 20 * 1024 ** 3 }),
};

const source = (): ModelSource => ({
  url: 'https://huggingface.co/o/r/resolve/0123456789abcdef0123456789abcdef01234567/model.gguf',
  bytes: CONTENT.length,
  sha256: createHash('sha256').update(CONTENT).digest('hex'),
  folder: 'llm',
});

const download = (
  extra: Partial<Parameters<ModelDownloader['download']>[0]> = {},
  rename?: (from: string, to: string) => Promise<void>,
) =>
  makeModelDownloader({
    disk: roomy,
    fetch: () =>
      Promise.resolve(
        new Response(wrong ? Buffer.alloc(CONTENT.length) : CONTENT, { status: 200 }),
      ),
    sleep: () => Promise.resolve(),
    ...(rename === undefined ? {} : { rename }),
  }).download({ source: source(), root, ...extra });

const rejection = async (promise: Promise<unknown>): Promise<AppError> => {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

const putOld = (): void => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, NAME), 'old revision');
};

/** The old file is moved aside by `makeRoom` (as the holding folder does) and comes back with the rollback. */
const holder = () => {
  const log: string[] = [];
  const makeRoom = () => {
    log.push('room');
    renameSync(join(dir, NAME), join(root, 'held'));
    return Promise.resolve(() => {
      log.push('back');
      renameSync(join(root, 'held'), join(dir, NAME));
      return Promise.resolve();
    });
  };
  return { log, makeRoom };
};

describe('a newer revision of an installed file', () => {
  it('is fetched beside the old file and swapped in only once verified', async () => {
    putOld();
    const { log, makeRoom } = holder();

    await download({ makeRoom });

    expect(log).toEqual(['room']);
    expect(readFileSync(join(dir, NAME)).equals(CONTENT)).toBe(true);
    expect(readFileSync(join(root, 'held'), 'utf8')).toBe('old revision');
  });

  it('leaves the old file working when the download fails or is cancelled', async () => {
    putOld();
    const { log, makeRoom } = holder();
    wrong = true;

    const failed = await rejection(download({ makeRoom }));
    const cancelled = await rejection(download({ makeRoom, signal: AbortSignal.abort() }));

    expect(failed.details).toMatchObject({ reason: 'integrity' });
    expect(cancelled.code).toBe('CANCELLED');
    expect(log).toEqual([]);
    expect(readFileSync(join(dir, NAME), 'utf8')).toBe('old revision');
  });

  it('keeps the old file and the verified part when the room is refused', async () => {
    putOld();
    const makeRoom = () =>
      Promise.reject(new AppError('CONFLICT', 'no', { details: { reason: 'active-llm' } }));

    const error = await rejection(download({ makeRoom }));

    expect(error.details).toMatchObject({ reason: 'active-llm' });
    expect(readFileSync(join(dir, NAME), 'utf8')).toBe('old revision');
    expect(existsSync(join(dir, `${NAME}.part`))).toBe(true);
  });

  it('puts the old file back when the new one cannot be moved into place', async () => {
    putOld();
    const { log, makeRoom } = holder();
    const broken = () => Promise.reject(Object.assign(new Error('x'), { code: 'EACCES' }));

    const error = await rejection(download({ makeRoom }, broken));

    expect(error.details).toMatchObject({ reason: 'io', restored: true });
    expect(log).toEqual(['room', 'back']);
    expect(readFileSync(join(dir, NAME), 'utf8')).toBe('old revision');
  });
});
