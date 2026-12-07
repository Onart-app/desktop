import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeImageTranscoder } from '../files/image-transcoder.ts';
import { makeSampleImage } from '../files/sample-images.ts';
import { makeBflClient } from './bfl-client.ts';
import { makeBflEngine } from './bfl-engine.ts';
import { startFakeBfl } from './testing/fake-bfl-server.ts';

import type { EngineJob } from '@onart/contracts';
import type { Engine, EngineProgress } from '@onart/core';
import type { FakeBfl, FakeBflBehavior } from './testing/fake-bfl-server.ts';

type EngineResult = Awaited<ReturnType<Engine['run']>>;

let dir: string;
let fake: FakeBfl | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-bfl-engine-'));
});
afterEach(async () => {
  await fake?.close();
  fake = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const JOB: EngineJob = {
  jobId: 'job_0000000001',
  engine: 'bfl',
  payload: { endpoint: 'flux-3.1-image', input: { prompt: 'a coin', width: 1024, height: 1024 } },
  inputs: [],
};

/** One call over a fake that answers `behavior`: how it ended, what it reported and the fake that saw it. */
const callWith = async (behavior: FakeBflBehavior, job: EngineJob = JOB) => {
  fake = await startFakeBfl({ behave: () => behavior });
  const held = fake;
  const engine = makeBflEngine({
    engineDir: dir,
    client: makeBflClient({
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

/** A job with two staged reference pictures, as FLUX 3.1's edit sends them. */
const editJob = async (): Promise<EngineJob> => {
  const inputs = await Promise.all(
    ['one.png', 'two.png'].map(async (name) => {
      const source = join(dir, name);
      writeFileSync(source, await makeSampleImage({ format: 'png', width: 32, height: 32 }));
      return { name, sha256: '0'.repeat(64), source };
    }),
  );
  return {
    ...JOB,
    payload: {
      endpoint: 'flux-3.1-image',
      input: {
        prompt: 'a coin',
        width: 1024,
        height: 1024,
        mode: 'fast',
        references: ['one.png', 'two.png'],
        referenceField: 'images',
      },
    },
    inputs,
  };
};

describe('a call to Black Forest Labs', () => {
  it('sends one POST with the references as base64 `images`, reads the result until it is ready and files the sample fetched at once', async () => {
    const { result, error, held, progress } = await callWith(
      { kind: 'ok', pending: 2 },
      await editJob(),
    );

    expect(error).toBeUndefined();
    expect(held.calls).toHaveLength(1);
    expect(held.calls[0]).toMatchObject({
      path: '/v1/flux-3.1-image',
      fields: { prompt: 'a coin', width: 1024, mode: 'fast' },
    });
    const images = held.calls[0]?.fields.images as string[];
    expect(images).toHaveLength(2);
    expect(
      images.every((one) => Buffer.from(one, 'base64').subarray(1, 4).toString() === 'PNG'),
    ).toBe(true);
    expect(existsSync(result?.outputs[0]?.path ?? '')).toBe(true);
    expect(result?.used?.requestId).toBe('bfl-req-1');
    expect(progress.some((one) => one.step === 50)).toBe(true);
    const pictures = held.requests.filter((request) => !request.path.startsWith('/v1/'));
    expect(pictures).toHaveLength(1);
    expect(
      held.requests.every((request) => request.keyedHeaders.every((name) => name === 'x-key')),
    ).toBe(true);
  });

  it('reports the cost the ready result settled the call at, in dollars', async () => {
    const { result, error } = await callWith({ kind: 'ok', cost: 4 });

    expect(error).toBeUndefined();
    expect(result?.used).toMatchObject({ requestId: 'bfl-req-1', cost: 0.04 });
  });

  it('fails as the content refusal and files no frame when the result says `Request Moderated`', async () => {
    const { result, error, held, progress } = await callWith({
      kind: 'ended',
      status: 'Request Moderated',
    });

    expect(result).toBeUndefined();
    expect(error).toMatchObject({
      code: 'PROVIDER_FAILED',
      details: { provider: 'bfl', reason: 'refused', requestId: 'bfl-req-1' },
    });
    expect(held.calls).toHaveLength(1);
    expect(progress.at(-1)).toEqual({ phase: 'running', requestId: 'bfl-req-1' });
  });

  it('reads the result again when a read fails, and still sent the one POST', async () => {
    const { result, error, held } = await callWith({ kind: 'ok', failPolls: 1 });

    expect(error).toBeUndefined();
    expect(result?.outputs).toHaveLength(1);
    expect(held.calls).toHaveLength(1);
    expect(held.requests.filter((request) => request.path === '/v1/get_result')).toHaveLength(3);
  });

  it('fails as no credit on a 402, sent once, and counts nothing as spent', async () => {
    const { error, held, progress } = await callWith({ kind: 'status', status: 402 });

    expect(error).toMatchObject({
      code: 'PROVIDER_FAILED',
      details: { provider: 'bfl', reason: 'balance', status: 402 },
    });
    expect(held.calls).toHaveLength(1);
    expect(progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
  });
});
