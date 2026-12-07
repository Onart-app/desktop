import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeImageTranscoder } from '../files/image-transcoder.ts';
import { makeSampleImage } from '../files/sample-images.ts';
import { makeGeminiClient } from './gemini-client.ts';
import { makeGeminiEngine } from './gemini-engine.ts';
import { startFakeGemini } from './testing/fake-gemini-server.ts';

import type { EngineJob } from '@onart/contracts';
import type { Engine, EngineProgress } from '@onart/core';
import type { FakeGemini, FakeGeminiBehavior } from './testing/fake-gemini-server.ts';

type EngineResult = Awaited<ReturnType<Engine['run']>>;

let dir: string;
let fake: FakeGemini | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-gemini-engine-'));
});
afterEach(async () => {
  await fake?.close();
  fake = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const JOB: EngineJob = {
  jobId: 'job_0000000001',
  engine: 'gemini',
  payload: {
    endpoint: 'gemini-nano-banana-2.1',
    input: { prompt: 'a coin', aspectRatio: '16:9', imageSize: '1K', seed: 7 },
  },
  inputs: [],
};

/** A client over the fake that answers `behavior`, with the key the fake holds (or the one given). */
const clientOver = (held: FakeGemini, key: string = held.key) =>
  makeGeminiClient({ baseUrl: held.baseUrl, key: () => key, fetch });

/** One call over a fake that answers `behavior`: how it ended, what it reported and the fake that saw it. */
const callWith = async (behavior: FakeGeminiBehavior, job: EngineJob = JOB) => {
  fake = await startFakeGemini({ behave: () => behavior });
  const held = fake;
  const engine = makeGeminiEngine({
    engineDir: dir,
    client: clientOver(held),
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

/** A job with two staged reference pictures. */
const editJob = async (): Promise<EngineJob> => {
  const inputs = await Promise.all(
    ['one.png', 'two.jpg'].map(async (name) => {
      const source = join(dir, name);
      writeFileSync(source, await makeSampleImage({ format: 'png', width: 32, height: 32 }));
      return { name, sha256: '0'.repeat(64), source };
    }),
  );
  return {
    ...JOB,
    payload: {
      endpoint: 'gemini-nano-banana-2.1',
      input: {
        prompt: 'a coin',
        aspectRatio: '16:9',
        imageSize: '1K',
        seed: 7,
        references: ['one.png', 'two.jpg'],
      },
    },
    inputs,
  };
};

describe('a call to Google Gemini', () => {
  it('sends one POST with a text part and the two references as inline data, files the returned picture, and the key rides in its header alone', async () => {
    const { result, error, held } = await callWith({ kind: 'ok' }, await editJob());

    expect(error).toBeUndefined();
    expect(held.calls).toHaveLength(1);
    expect(held.calls[0]?.model).toBe('gemini-nano-banana-2.1');
    const body = held.calls[0]?.fields as {
      contents: { parts: { text?: string; inlineData?: { mimeType: string; data: string } }[] }[];
      generationConfig: unknown;
    };
    const parts = body.contents[0]?.parts ?? [];
    expect(parts.filter((part) => part.text !== undefined)).toEqual([{ text: 'a coin' }]);
    expect(parts.flatMap((part) => (part.inlineData ? [part.inlineData.mimeType] : []))).toEqual([
      'image/png',
      'image/jpeg',
    ]);
    expect(body.generationConfig).toEqual({
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio: '16:9', imageSize: '1K' },
      seed: 7,
    });
    expect(existsSync(result?.outputs[0]?.path ?? '')).toBe(true);
    expect(held.requests.every((request) => request.query === '')).toBe(true);
    expect(
      held.requests.every((request) =>
        request.keyedHeaders.every((name) => name === 'x-goog-api-key'),
      ),
    ).toBe(true);
    expect(held.requests.every((request) => request.key === held.key)).toBe(true);
  });

  it('fails as the content refusal and files no frame when the answer ends as IMAGE_SAFETY, sent once', async () => {
    const { result, error, held } = await callWith({ kind: 'ended', finishReason: 'IMAGE_SAFETY' });

    expect(result).toBeUndefined();
    expect(error).toMatchObject({
      code: 'PROVIDER_FAILED',
      details: { provider: 'gemini', reason: 'refused' },
    });
    expect(held.calls).toHaveLength(1);
  });

  it.each<[string, FakeGeminiBehavior, string]>([
    ['a blocked prompt', { kind: 'blocked', blockReason: 'PROHIBITED_CONTENT' }, 'refused'],
    ['a candidate that ends as NO_IMAGE', { kind: 'ended', finishReason: 'NO_IMAGE' }, 'other'],
    ['a success with no picture part', { kind: 'empty' }, 'other'],
  ])('fails typed and files no frame for %s', async (_name, behavior, reason) => {
    const { result, error, held } = await callWith(behavior);

    expect(result).toBeUndefined();
    expect(error).toMatchObject({ code: 'PROVIDER_FAILED', details: { reason } });
    expect(held.calls).toHaveLength(1);
  });

  it('fails as busy on a 429 and counts one POST and nothing spent', async () => {
    const { error, held, progress } = await callWith({ kind: 'status', status: 429 });

    expect(error).toMatchObject({
      code: 'PROVIDER_FAILED',
      details: { provider: 'gemini', reason: 'rate-limit', status: 429 },
    });
    expect(held.calls).toHaveLength(1);
    expect(progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
  });

  // a 400 refusal of the fake names API_KEY_INVALID in its details, as Google's does
  it.each([400, 401, 403] as const)(
    'reads %s as a key the service refuses, in the check of a key',
    async (refusal) => {
      fake = await startFakeGemini({ refusal });

      await expect(
        clientOver(fake, 'a-key-the-service-refuses').check(new AbortController().signal),
      ).rejects.toMatchObject({ code: 'PROVIDER_FAILED', details: { reason: 'auth' } });
      await expect(clientOver(fake).check(new AbortController().signal)).resolves.toBeUndefined();
    },
  );
});
