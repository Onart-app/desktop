import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeImageTranscoder } from '../files/image-transcoder.ts';
import { makeSampleImage } from '../files/sample-images.ts';
import { makeOpenAiImagesClient } from './openai-images-client.ts';
import { makeOpenAiImagesEngine } from './openai-images-engine.ts';
import { startFakeOpenAiImages } from './testing/fake-openai-images-server.ts';

import type { EngineJob } from '@onart/contracts';
import type { Engine, EngineProgress } from '@onart/core';
import type {
  FakeOpenAiImages,
  FakeOpenAiImagesBehavior,
} from './testing/fake-openai-images-server.ts';

type EngineResult = Awaited<ReturnType<Engine['run']>>;

let dir: string;
let fake: FakeOpenAiImages | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-openai-images-engine-'));
});
afterEach(async () => {
  await fake?.close();
  fake = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const JOB: EngineJob = {
  jobId: 'job_0000000001',
  engine: 'openai',
  payload: { endpoint: 'gpt-image-2', input: { model: 'gpt-image-2', prompt: 'a coin', n: 1 } },
  inputs: [],
};

/** One call over a fake that answers `behavior`: how it ended, what it reported and the calls the fake saw. */
const callWith = async (behavior: FakeOpenAiImagesBehavior, job: EngineJob = JOB) => {
  fake = await startFakeOpenAiImages({ behave: () => behavior });
  const held = fake;
  const engine = makeOpenAiImagesEngine({
    provider: 'openai',
    engineDir: dir,
    client: makeOpenAiImagesClient({
      provider: 'openai',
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

describe('a call to a service on the OpenAI images wire', () => {
  it.each([
    [{ kind: 'status', status: 401 }, 'auth'],
    [{ kind: 'status', status: 429, code: 'insufficient_quota' }, 'balance'],
    [{ kind: 'status', status: 429 }, 'rate-limit'],
    [{ kind: 'status', status: 400, code: 'content_policy_violation' }, 'refused'],
    [{ kind: 'status', status: 503 }, 'unreachable'],
    [{ kind: 'error-body' }, 'refused'],
  ] as const)(
    'fails for %j as `%s` and is sent once, the service’s own answer meaning nothing was charged',
    async (behavior, reason) => {
      const { error, held, progress } = await callWith(behavior);

      expect(error).toMatchObject({
        code: 'PROVIDER_FAILED',
        details: { provider: 'openai', reason },
      });
      expect(held.calls).toHaveLength(1);
      expect(progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
    },
  );

  it('sends once and reports an id of its own when the connection broke after the service had the request', async () => {
    const { error, held, progress } = await callWith({ kind: 'drop' });

    expect(error).toMatchObject({ code: 'PROVIDER_FAILED', details: { reason: 'unreachable' } });
    expect(held.calls).toHaveLength(1);
    expect(progress.some((one) => one.requestId?.startsWith('openai-') === true)).toBe(true);
  });

  it('reports the service’s id of a call it answered with success but no picture, so the call that may have been charged is recorded', async () => {
    const { error, held, progress } = await callWith({ kind: 'blank' });

    expect(error).toMatchObject({ code: 'PROVIDER_FAILED', details: { reason: 'other' } });
    expect(held.calls).toHaveLength(1);
    expect(progress.at(-1)?.requestId).toBe('req-1');
  });

  it('reports an id of its own before the request leaves, so a restart in flight finds the call as possibly charged', async () => {
    fake = await startFakeOpenAiImages({ behave: () => ({ kind: 'hold' }) });
    const held = fake;
    const engine = makeOpenAiImagesEngine({
      provider: 'openai',
      engineDir: dir,
      client: makeOpenAiImagesClient({
        provider: 'openai',
        baseUrl: held.baseUrl,
        key: () => held.key,
        fetch,
        sleep: () => Promise.resolve(),
      }),
      transcoder: makeImageTranscoder(),
    });
    const progress: EngineProgress[] = [];
    const ended = engine.run(JOB, new AbortController().signal, (next) => progress.push(next));
    await held.called(1);

    expect(progress.some((one) => one.requestId?.startsWith('openai-') === true)).toBe(true);

    held.release();
    await ended.catch(() => undefined); // the answer is not the point here; the call just has to end
  });

  it('never aborts the paid call on a cancel: it ends the job once the answer is in, sent once and recorded', async () => {
    fake = await startFakeOpenAiImages({ behave: () => ({ kind: 'hold' }) });
    const held = fake;
    const engine = makeOpenAiImagesEngine({
      provider: 'openai',
      engineDir: dir,
      client: makeOpenAiImagesClient({
        provider: 'openai',
        baseUrl: held.baseUrl,
        key: () => held.key,
        fetch,
        sleep: () => Promise.resolve(),
      }),
      transcoder: makeImageTranscoder(),
    });
    const cancel = new AbortController();
    const progress: EngineProgress[] = [];
    const ended = engine.run(JOB, cancel.signal, (next) => progress.push(next));
    await held.called(1);
    cancel.abort();
    held.release();

    await expect(ended).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(held.calls).toHaveLength(1);
    expect(progress.at(-1)?.requestId).toBe('req-1');
  });

  it.each([['ok'], ['url']] as const)(
    'files the picture as a PNG when the answer holds it as `%s`, with the service’s id of the call, fetched with no key',
    async (kind) => {
      const { result, held, error } = await callWith({ kind });

      expect(error).toBeUndefined();
      expect(result?.used?.requestId).toBe('req-1');
      expect(existsSync(result?.outputs[0]?.path ?? '')).toBe(true);
      expect(held.calls.map((call) => call.path)).toEqual(['/images/generations']);
      const pictures = held.requests.filter((request) => request.path.startsWith('/files/'));
      expect(pictures.every((request) => request.authorization === undefined)).toBe(true);
      expect(pictures).toHaveLength(kind === 'url' ? 1 : 0);
    },
  );

  it('sends the staged references as the files of one multipart edit, and sends nothing when one cannot be read', async () => {
    const source = join(dir, 'ref.png');
    writeFileSync(source, await makeSampleImage({ format: 'png', width: 32, height: 32 }));
    const staged = { name: 'ref.png', sha256: '0'.repeat(64), source };
    const edit: EngineJob = {
      ...JOB,
      payload: {
        endpoint: 'gpt-image-2',
        input: { model: 'gpt-image-2', prompt: 'a coin', n: 1, references: ['ref.png'] },
      },
      inputs: [staged],
    };

    const sent = await callWith({ kind: 'ok' }, edit);
    expect(sent.error).toBeUndefined();
    expect(sent.held.calls).toMatchObject([
      { path: '/images/edits', files: ['ref.png'], fields: { prompt: 'a coin' } },
    ]);
    await fake?.close();

    const lost = await callWith(
      { kind: 'ok' },
      { ...edit, inputs: [{ ...staged, source: join(dir, 'gone.png') }] },
    );
    expect(lost.error).toMatchObject({ code: 'PROVIDER_FAILED', details: { reason: 'other' } });
    expect(lost.held.calls).toHaveLength(0);
  });
});
