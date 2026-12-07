import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeImageTranscoder } from '../files/image-transcoder.ts';
import { makeSampleImage } from '../files/sample-images.ts';
import { makeRunwareClient } from './runware-client.ts';
import { makeRunwareEngine } from './runware-engine.ts';
import { startFakeRunware } from './testing/fake-runware-server.ts';

import type { EngineJob } from '@onart/contracts';
import type { Engine, EngineProgress } from '@onart/core';
import type { FakeRunware, FakeRunwareBehavior } from './testing/fake-runware-server.ts';

type EngineResult = Awaited<ReturnType<Engine['run']>>;

let dir: string;
let fake: FakeRunware | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-runware-engine-'));
});
afterEach(async () => {
  await fake?.close();
  fake = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const JOB: EngineJob = {
  jobId: 'job_0000000001',
  engine: 'runware',
  payload: {
    endpoint: 'runware:400@4',
    input: { positivePrompt: 'a coin', width: 1024, height: 1024, seed: 7 },
  },
  inputs: [],
};

/** One call over a fake that answers `behavior`: how it ended, what it reported and the fake that saw it. */
const callWith = async (behavior: FakeRunwareBehavior, job: EngineJob = JOB) => {
  fake = await startFakeRunware({ behave: () => behavior });
  const held = fake;
  const engine = makeRunwareEngine({
    engineDir: dir,
    client: makeRunwareClient({
      baseUrl: held.baseUrl,
      key: () => held.key,
      fetch,
      sleep: () => Promise.resolve(),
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

/** A job with one staged reference picture, as an edit sends it. */
const editJob = async (): Promise<EngineJob> => {
  const source = join(dir, 'one.png');
  writeFileSync(source, await makeSampleImage({ format: 'png', width: 32, height: 32 }));
  return {
    ...JOB,
    payload: {
      endpoint: 'runware:400@4',
      input: { positivePrompt: 'a coin', width: 1024, height: 1024, references: ['one.png'] },
    },
    inputs: [{ name: 'one.png', sha256: '0'.repeat(64), source }],
  };
};

describe('a call to Runware', () => {
  it('sends one task POST with the references as data URIs under `inputs`, files the picture fetched at once and reports the cost it settled', async () => {
    const { result, error, held } = await callWith({ kind: 'ok', cost: 0.0033 }, await editJob());

    expect(error).toBeUndefined();
    expect(held.calls).toHaveLength(1);
    expect(held.calls[0]?.fields).toMatchObject({
      taskType: 'imageInference',
      model: 'runware:400@4',
      positivePrompt: 'a coin',
      width: 1024,
      deliveryMethod: 'sync',
      includeCost: true,
      numberResults: 1,
      outputFormat: 'PNG',
    });
    const images = (held.calls[0]?.fields.inputs as { referenceImages: string[] }).referenceImages;
    expect(images).toHaveLength(1);
    expect(images[0]?.startsWith('data:image/png;base64,')).toBe(true);
    expect(existsSync(result?.outputs[0]?.path ?? '')).toBe(true);
    expect(result?.used).toMatchObject({ cost: 0.0033 });
    expect(held.requests.filter((request) => request.path.startsWith('/files/'))).toHaveLength(1);
    expect(
      held.requests.every((request) =>
        request.keyedHeaders.every((name) => name === 'authorization'),
      ),
    ).toBe(true);
  });

  it('fails as no credit on a 402, sent once, and counts nothing as spent', async () => {
    const { error, held, progress } = await callWith({ kind: 'status', status: 402 });

    expect(error).toMatchObject({
      code: 'PROVIDER_FAILED',
      details: { provider: 'runware', reason: 'balance', status: 402 },
    });
    expect(held.calls).toHaveLength(1);
    expect(progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
  });

  it('reads the `errors` a 200 answers in place of a result as a failure, sent once', async () => {
    const { result, error, held } = await callWith({ kind: 'errors' });

    expect(result).toBeUndefined();
    expect(error).toMatchObject({ code: 'PROVIDER_FAILED', details: { provider: 'runware' } });
    expect(held.calls).toHaveLength(1);
  });

  it('keeps the id of the call as possibly charged when the answer names no picture', async () => {
    const { result, error, progress } = await callWith({ kind: 'blank' });

    expect(result).toBeUndefined();
    expect(error).toMatchObject({ code: 'PROVIDER_FAILED', details: { reason: 'other' } });
    expect(progress.at(-1)).not.toHaveProperty('notCharged');
  });
});
