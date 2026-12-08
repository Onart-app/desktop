import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sizeOf } from './download-job.ts';
import { transfer } from './download-transfer.ts';

import type { Job } from './download-job.ts';

const BODY = Buffer.from('the whole model, byte for byte');
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dl-transfer-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A job whose server answers the whole body with a 200 (it ignores any Range). */
const jobFor = (part: string): Job => ({
  deps: {
    disk: { usage: () => Promise.resolve({ freeBytes: 1 << 30, totalBytes: 1 << 31 }) },
    fetch: () =>
      Promise.resolve(
        new Response(BODY, { status: 200, headers: { 'content-length': String(BODY.length) } }),
      ),
    sleep: () => Promise.resolve(),
    rename: () => Promise.resolve(),
    maxAttempts: 1,
    retryBaseMs: 1,
    headers: {},
  },
  source: {
    url: 'https://huggingface.co/x/y/resolve/0123456789abcdef0123456789abcdef01234567/m.safetensors',
    bytes: BODY.length,
    sha256: createHash('sha256').update(BODY).digest('hex'),
    folder: 'vae',
  },
  name: 'm.safetensors',
  root: dir,
  dir,
  target: join(dir, 'm.safetensors'),
  part,
  signal: undefined,
  state: { hash: createHash('sha256'), blob: undefined, length: 0 },
  reused: 0,
  report: () => undefined,
});

describe('transfer', () => {
  it('replaces a .part it knows no bytes of, so a stat that could not tell never doubles the file', async () => {
    const part = join(dir, 'm.safetensors.part');
    writeFileSync(part, Buffer.alloc(40, 1));

    await transfer(jobFor(part));

    expect(readFileSync(part).equals(BODY)).toBe(true);
  });
});

describe('sizeOf', () => {
  it('reads a missing file as empty and any other stat failure as a failure', async () => {
    expect(await sizeOf(join(dir, 'nothing.part'))).toBe(0);

    const error = await sizeOf(join(dir, 'bad\0name.part')).then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).details).toMatchObject({ reason: 'io' });
  });
});
