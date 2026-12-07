import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeImageTranscoder } from '../files/image-transcoder.ts';
import { makeSampleImage } from '../files/sample-images.ts';
import { makeIdeogramClient } from './ideogram-client.ts';
import { makeIdeogramEngine } from './ideogram-engine.ts';
import { startFakeIdeogram } from './testing/fake-ideogram-server.ts';

import type { EngineJob } from '@onart/contracts';
import type { Engine, EngineProgress } from '@onart/core';
import type {
  FakeIdeogram,
  FakeIdeogramBehavior,
  FakeIdeogramOptions,
} from './testing/fake-ideogram-server.ts';

type EngineResult = Awaited<ReturnType<Engine['run']>>;

let dir: string;
let fake: FakeIdeogram | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-ideogram-engine-'));
});
afterEach(async () => {
  await fake?.close();
  fake = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const JOB: EngineJob = {
  jobId: 'job_0000000001',
  engine: 'ideogram',
  payload: {
    endpoint: 'generate/ideogram-4-6',
    input: { prompt: 'a coin', size: '1024x1024', quality: 'medium', seed: 7 },
  },
  inputs: [],
};

/** One call over a fake that answers `behavior` (and `options`): how it ended, what it reported and the fake that saw it. */
const callWith = async (
  behavior: FakeIdeogramBehavior,
  job: EngineJob = JOB,
  options: FakeIdeogramOptions = {},
) => {
  fake = await startFakeIdeogram({ ...options, behave: () => behavior });
  const held = fake;
  const engine = makeIdeogramEngine({
    engineDir: dir,
    client: makeIdeogramClient({
      baseUrl: held.baseUrl,
      key: () => held.key,
      fetch,
      sleep: () => Promise.resolve(),
      now: Date.now,
    }),
    transcoder: makeImageTranscoder(),
  });
  const progress: EngineProgress[] = [];
  const outcome: { result?: EngineResult; error?: unknown } = await engine
    .run(job, new AbortController().signal, (next) => progress.push(next))
    .then(
      (result) => ({ result }),
      (error: unknown) => ({ error }),
    );
  return { ...outcome, progress, held };
};

/** A precise-edit job with a base picture, a reference and a mask staged. */
const editJob = async (): Promise<EngineJob> => {
  const inputs = await Promise.all(
    ['base.png', 'ref.png', 'mask.png'].map(async (name) => {
      const source = join(dir, name);
      writeFileSync(source, await makeSampleImage({ format: 'png', width: 32, height: 32 }));
      return { name, sha256: '0'.repeat(64), source };
    }),
  );
  return {
    ...JOB,
    payload: {
      endpoint: 'precise-edit/ideogram-4-6',
      input: {
        prompt: 'a coin',
        quality: 'high',
        seed: 7,
        references: ['base.png', 'ref.png'],
        mask: 'mask.png',
      },
    },
    inputs,
  };
};

describe('a call to Ideogram', () => {
  it('quotes the price first, sends one asynchronous POST after it, reads the generation until it is completed and reports the quote as the cost', async () => {
    const { result, error, held, progress } = await callWith({ kind: 'ok', pending: 2 });

    expect(error).toBeUndefined();
    const posts = held.requests.filter((request) => request.method === 'POST');
    expect(posts.map((request) => request.query)).toEqual(['?dry_run=true', '']);
    expect(held.requests[0]).toMatchObject({ method: 'POST', query: '?dry_run=true' });
    expect(held.calls).toMatchObject([
      {
        path: 'generate/ideogram-4-6',
        fields: { prompt: 'a coin', size: '1024x1024', async: 'true' },
      },
    ]);
    expect(result?.used).toMatchObject({ requestId: 'ideo-gen-1', cost: 0.06 });
    expect(existsSync(result?.outputs[0]?.path ?? '')).toBe(true);
    expect(progress.at(-1)).toEqual({ phase: 'running', requestId: 'ideo-gen-1' });
    expect(
      held.requests.every((request) => request.keyedHeaders.every((name) => name === 'api-key')),
    ).toBe(true);
  });

  it('sends nothing paid and counts nothing as spent when the price quote fails', async () => {
    const { error, held, progress } = await callWith({ kind: 'ok' }, JOB, { quoteFails: 402 });

    expect(error).toMatchObject({
      code: 'PROVIDER_FAILED',
      details: { provider: 'ideogram', reason: 'balance', status: 402 },
    });
    expect(held.calls).toHaveLength(0);
    expect(progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
  });

  it('counts nothing as spent when the service ends the generation as failed, and a 402 on the POST, each sent once', async () => {
    const failed = await callWith({ kind: 'failed', reason: 'the render broke' });

    expect(failed.error).toMatchObject({
      code: 'PROVIDER_FAILED',
      details: { provider: 'ideogram', reason: 'other', message: 'the render broke' },
    });
    expect(failed.held.calls).toHaveLength(1);
    expect(failed.progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
    await failed.held.close();

    const broke = await callWith({ kind: 'status', status: 402, reject: 'insufficient_funds' });

    expect(broke.error).toMatchObject({ details: { reason: 'balance', status: 402 } });
    expect(broke.held.calls).toHaveLength(1);
    expect(broke.progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
  });

  it('fails as the content refusal and keeps the call as possibly charged when the picture is held back', async () => {
    const { result, error, progress } = await callWith({ kind: 'unsafe' });

    expect(result).toBeUndefined();
    expect(error).toMatchObject({
      code: 'PROVIDER_FAILED',
      details: { provider: 'ideogram', reason: 'refused', requestId: 'ideo-gen-1' },
    });
    expect(progress.at(-1)).toEqual({ phase: 'running', requestId: 'ideo-gen-1' });
  });

  it('sends an edit as one multipart body: the base as `image`, the others as `reference_images`, the mask as `mask`', async () => {
    const { error, held } = await callWith({ kind: 'ok' }, await editJob());

    expect(error).toBeUndefined();
    expect(held.calls).toHaveLength(1);
    expect(held.calls[0]).toMatchObject({
      path: 'precise-edit/ideogram-4-6',
      fields: { prompt: 'a coin', quality: 'high' },
    });
    expect(held.calls[0]?.files.map((file) => file.field)).toEqual([
      'image',
      'reference_images',
      'mask',
    ]);
  });
});
