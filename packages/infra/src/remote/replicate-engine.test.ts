import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeImageTranscoder } from '../files/image-transcoder.ts';
import { makeReplicateClient } from './replicate-client.ts';
import { makeReplicateEngine } from './replicate-engine.ts';
import { startFakeReplicate } from './testing/fake-replicate-server.ts';

import type { EngineJob } from '@onart/contracts';
import type { Engine, EngineProgress } from '@onart/core';
import type { FakeReplicate, FakeReplicateBehavior } from './testing/fake-replicate-server.ts';

type EngineResult = Awaited<ReturnType<Engine['run']>>;

let dir: string;
let fake: FakeReplicate | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-replicate-engine-'));
});
afterEach(async () => {
  await fake?.close();
  fake = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const JOB: EngineJob = {
  jobId: 'job_0000000001',
  engine: 'replicate',
  payload: {
    endpoint: 'black-forest-labs/flux-schnell',
    input: { prompt: 'a coin', aspect_ratio: '1:1', seed: 7, output_format: 'png' },
  },
  inputs: [],
};

/** One call over a fake that answers `behavior`: how it ended, what it reported and the fake that saw it. `sleep` stands in for the pause between two reads. */
const callWith = async (
  behavior: FakeReplicateBehavior,
  signal: AbortSignal = new AbortController().signal,
  sleep: () => Promise<void> = () => Promise.resolve(),
) => {
  fake = await startFakeReplicate({ behave: () => behavior });
  const held = fake;
  const engine = makeReplicateEngine({
    engineDir: dir,
    client: makeReplicateClient({
      baseUrl: held.baseUrl,
      key: () => held.key,
      fetch,
      sleep,
      now: Date.now,
    }),
    transcoder: makeImageTranscoder(),
  });
  const progress: EngineProgress[] = [];
  const outcome: { result?: EngineResult; error?: unknown } = await engine
    .run(JOB, signal, (next) => progress.push(next))
    .then(
      (result) => ({ result }),
      (error: unknown) => ({ error }),
    );
  return { ...outcome, progress, held };
};

describe('a call to Replicate', () => {
  it('sends one prediction POST asked to wait, files the picture it answers and sends the token to the API and the picture alone', async () => {
    const { result, error, held, progress } = await callWith({ kind: 'ok' });

    expect(error).toBeUndefined();
    expect(held.calls).toEqual([
      {
        model: 'black-forest-labs/flux-schnell',
        input: JOB.payload.input,
        prefer: 'wait=60',
      },
    ]);
    expect(existsSync(result?.outputs[0]?.path ?? '')).toBe(true);
    expect(result?.used).toMatchObject({ requestId: 'rep-pred-1' });
    expect(progress.at(-1)).toEqual({ phase: 'running', requestId: 'rep-pred-1' });
    expect(
      held.requests.every((request) =>
        request.keyedHeaders.every((name) => name === 'authorization'),
      ),
    ).toBe(true);
  });

  it.each([
    { how: 'a 202', answer: 202 },
    { how: 'a 201 that says processing', answer: 201 },
  ] as const)(
    'reads the prediction at its own address and files the frame after $how',
    async ({ answer }) => {
      const { result, error, held } = await callWith({ kind: 'polled', pending: 2, answer });

      expect(error).toBeUndefined();
      expect(existsSync(result?.outputs[0]?.path ?? '')).toBe(true);
      expect(held.calls).toHaveLength(1);
      expect(
        held.requests.filter((request) => request.path === '/v1/predictions/rep-pred-1'),
      ).toHaveLength(3);
    },
  );

  it.each([
    { kind: 'status', status: 401 },
    { kind: 'status', status: 402 },
    { kind: 'status', status: 429 },
    { kind: 'status', status: 422 },
    { kind: 'status', status: 500 },
    { kind: 'ends', status: 'failed', error: 'the model ran out of memory\nwith a trace' },
    { kind: 'ends', status: 'aborted' },
    { kind: 'drop' },
  ] as const satisfies readonly FakeReplicateBehavior[])(
    'fails by the reason of its answer with one prediction POST in the log: %j',
    async (behavior) => {
      const { error, held } = await callWith(behavior);

      const reasons = {
        401: 'auth',
        402: 'balance',
        429: 'rate-limit',
        422: 'other',
        500: 'unreachable',
      } as const;
      const expected =
        behavior.kind === 'status'
          ? reasons[behavior.status]
          : behavior.kind === 'drop'
            ? 'unreachable'
            : behavior.status === 'aborted'
              ? 'timeout'
              : 'other';
      expect(error).toMatchObject({
        code: 'PROVIDER_FAILED',
        details: { provider: 'replicate', reason: expected },
      });
      expect(held.calls).toHaveLength(1);
    },
  );

  it('gives the service’s own first line as the reason of a failed prediction and of a refused input', async () => {
    const failed = await callWith({
      kind: 'ends',
      status: 'failed',
      error: 'out of memory\nat line 4',
    });
    expect(failed.error).toMatchObject({ details: { message: 'out of memory' } });
    await failed.held.close();

    const refused = await callWith({ kind: 'status', status: 422 });
    expect(refused.error).toMatchObject({
      details: { message: 'Input validation failed: width must be a multiple of 32', status: 422 },
    });
  });

  it('posts the prediction’s cancel address and ends cancelled when the run is cancelled while it is read', async () => {
    const run = new AbortController();
    const { error, held } = await callWith({ kind: 'polled', pending: 1000 }, run.signal, () => {
      run.abort();
      return Promise.resolve();
    });

    expect(error).toMatchObject({ code: 'CANCELLED' });
    expect(held.cancels).toEqual(['rep-pred-1']);
    expect(held.calls).toHaveLength(1);
  });
});
