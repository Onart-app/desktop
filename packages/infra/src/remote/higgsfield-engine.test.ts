import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeImageTranscoder } from '../files/image-transcoder.ts';
import { makeHiggsfieldClient } from './higgsfield-client.ts';
import { makeHiggsfieldEngine } from './higgsfield-engine.ts';
import { startFakeHiggsfield } from './testing/fake-higgsfield-server.ts';

import type { EngineJob } from '@onart/contracts';
import type { Engine, EngineProgress } from '@onart/core';
import type {
  FakeHiggsfield,
  FakeHiggsfieldBehavior,
  FakeHiggsfieldOptions,
} from './testing/fake-higgsfield-server.ts';

type EngineResult = Awaited<ReturnType<Engine['run']>>;

let dir: string;
let fakes: FakeHiggsfield[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-higgsfield-engine-'));
});
afterEach(async () => {
  await Promise.all(fakes.map((one) => one.close()));
  fakes = [];
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const PATH = 'higgsfield-ai/soul/standard';

const JOB: EngineJob = {
  jobId: 'job_0000000001',
  engine: 'higgsfield',
  payload: { endpoint: PATH, input: { prompt: 'a coin', aspect_ratio: '1:1', resolution: '720p' } },
  inputs: [],
};

/** The client of a fake, with a `sleep` that stands in for the pause between two reads. */
const clientOf = (held: FakeHiggsfield, sleep: () => Promise<void> = () => Promise.resolve()) =>
  makeHiggsfieldClient({
    baseUrl: held.baseUrl,
    key: () => held.key,
    fetch,
    sleep,
    now: Date.now,
  });

/** One call over a fake that answers `behavior` (and `options`): how it ended, what it reported and the fake that saw it. */
const callWith = async (
  behavior: FakeHiggsfieldBehavior,
  options: FakeHiggsfieldOptions & { readonly spendLeft?: number } = {},
  run: { readonly signal?: AbortSignal; readonly sleep?: () => Promise<void> } = {},
) => {
  const { spendLeft, ...fakeOptions } = options;
  const held = await startFakeHiggsfield({ ...fakeOptions, behave: () => behavior });
  fakes.push(held);
  const engine = makeHiggsfieldEngine({
    engineDir: dir,
    client: clientOf(held, run.sleep),
    transcoder: makeImageTranscoder(),
  });
  const progress: EngineProgress[] = [];
  const outcome: { result?: EngineResult; error?: unknown } = await engine
    .run(
      spendLeft === undefined ? JOB : { ...JOB, spendLeft },
      run.signal ?? new AbortController().signal,
      (next) => progress.push(next),
    )
    .then(
      (result) => ({ result }),
      (error: unknown) => ({ error }),
    );
  return { ...outcome, progress, held };
};

describe('a call to Higgsfield', () => {
  it('quotes the price, sends one POST after it, reads the request until it is completed, reports the quote as the cost and sends the key to the API alone', async () => {
    const { result, error, held, progress } = await callWith({ kind: 'ok', queued: 1 });

    expect(error).toBeUndefined();
    expect(held.requests.filter((one) => one.method === 'POST').map((one) => one.path)).toEqual([
      `/estimate/${PATH}`,
      `/${PATH}`,
    ]);
    expect(held.estimates[0]?.body).toEqual(JOB.payload.input);
    expect(held.calls).toHaveLength(1);
    expect(held.calls[0]?.idempotencyKey).toBeTruthy();
    expect(existsSync(result?.outputs[0]?.path ?? '')).toBe(true);
    expect(result?.used).toMatchObject({ requestId: 'hf-req-1', cost: 0.094 });
    expect(progress.at(-1)).toEqual({ phase: 'running', requestId: 'hf-req-1' });
    expect(progress.filter((one) => one.quote !== undefined)).toEqual([
      { phase: 'running', quote: 0.094 },
    ]);
    expect(
      held.requests.every((one) => one.keyedHeaders.every((name) => name === 'authorization')),
    ).toBe(true);
  });

  it('sends the key to no host but the API’s: a picture the status names on another host is fetched with no key', async () => {
    const storage = await startFakeHiggsfield();
    fakes.push(storage);

    const { error, held } = await callWith({ kind: 'ok' }, { pictureAt: storage.baseUrl });

    expect(error).toBeUndefined();
    expect(held.requests.some((one) => one.path.startsWith('/files/'))).toBe(false);
    expect(storage.requests.filter((one) => one.path.startsWith('/files/'))).toHaveLength(1);
    expect(storage.requests.every((one) => one.keyedHeaders.length === 0)).toBe(true);
  });

  it('judges the quote against what is left of the monthly limit and sends nothing paid when it passes', async () => {
    const { error, held, progress } = await callWith(
      { kind: 'ok' },
      { quote: '0.094', spendLeft: 0.05 },
    );

    expect(error).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'spend-limit', price: 0.094, left: 0.05 },
    });
    expect(progress.some((one) => one.quote !== undefined)).toBe(false);
    expect(held.estimates).toHaveLength(1);
    expect(held.calls).toEqual([]);
  });

  it('sends nothing paid when the price quote fails', async () => {
    const { error, held, progress } = await callWith({ kind: 'ok' }, { quoteFails: 429 });

    expect(error).toMatchObject({ code: 'PROVIDER_FAILED', details: { reason: 'rate-limit' } });
    expect(held.calls).toEqual([]);
    expect(progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
  });

  it.each([
    { kind: 'status', status: 401 },
    { kind: 'status', status: 403 },
    { kind: 'status', status: 429 },
    { kind: 'status', status: 400 },
    { kind: 'status', status: 500 },
    { kind: 'ends', status: 'failed' },
    { kind: 'ends', status: 'nsfw' },
    { kind: 'drop' },
  ] as const satisfies readonly FakeHiggsfieldBehavior[])(
    'fails by the reason of its answer with one paid POST at most in the log: %j',
    async (behavior) => {
      const { error, held } = await callWith(behavior);

      const reasons = {
        401: 'auth',
        403: 'balance',
        429: 'rate-limit',
        400: 'other',
        500: 'unreachable',
      } as const;
      const expected =
        behavior.kind === 'status'
          ? reasons[behavior.status]
          : behavior.kind === 'drop'
            ? 'unreachable'
            : behavior.status === 'nsfw'
              ? 'refused'
              : 'other';
      expect(error).toMatchObject({
        code: 'PROVIDER_FAILED',
        details: { provider: 'higgsfield', reason: expected },
      });
      expect(held.calls).toHaveLength(1);
    },
  );

  it('gives the service’s own first line for a refused input and records a failed or moderated request as not charged', async () => {
    const refused = await callWith({ kind: 'status', status: 400 });
    expect(refused.error).toMatchObject({
      details: { message: 'Invalid parameters: aspect_ratio is not allowed', status: 400 },
    });

    const failed = await callWith({ kind: 'ends', status: 'failed', error: 'out of memory\nat 4' });
    expect(failed.error).toMatchObject({ details: { message: 'out of memory' } });
    expect(failed.progress.at(-1)).toEqual({ phase: 'running', notCharged: true });

    const moderated = await callWith({ kind: 'ends', status: 'nsfw' });
    expect(moderated.progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
  });

  it('posts the cancel address and ends cancelled, not charged, when the run is cancelled while the request is queued', async () => {
    const run = new AbortController();
    const { error, held, progress } = await callWith(
      { kind: 'ok', queued: 1000 },
      {},
      {
        signal: run.signal,
        sleep: () => {
          run.abort();
          return Promise.resolve();
        },
      },
    );

    expect(error).toMatchObject({ code: 'CANCELLED' });
    expect(held.cancels).toEqual(['hf-req-1']);
    expect(held.calls).toHaveLength(1);
    expect(progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
  });

  it('reads on to the end and files the frame when the run is cancelled once the request runs, since Higgsfield cannot stop it', async () => {
    const run = new AbortController();
    const { result, error, held } = await callWith(
      { kind: 'ok', running: 3 },
      {},
      {
        signal: run.signal,
        sleep: () => {
          run.abort();
          return Promise.resolve();
        },
      },
    );

    expect(error).toBeUndefined();
    expect(held.cancels).toEqual([]);
    expect(existsSync(result?.outputs[0]?.path ?? '')).toBe(true);
    expect(result?.used).toMatchObject({ requestId: 'hf-req-1', cost: 0.094 });
  });
});

describe('the check of a Higgsfield key', () => {
  const checkOf = async (options: FakeHiggsfieldOptions, key?: string) => {
    const held = await startFakeHiggsfield(options);
    fakes.push(held);
    const client = makeHiggsfieldClient({
      baseUrl: held.baseUrl,
      key: () => key ?? held.key,
      fetch,
      sleep: () => Promise.resolve(),
      now: Date.now,
    });
    return {
      held,
      outcome: await client.check(new AbortController().signal).then(
        () => 'accepted',
        (error: unknown) => error,
      ),
    };
  };

  it('accepts a key the service quotes for, even when the account has no credit, and refuses a key it does not hold or one it says is disabled', async () => {
    const accepted = await checkOf({});
    expect(accepted.outcome).toBe('accepted');
    expect(accepted.held.calls).toEqual([]);

    expect((await checkOf({ quoteFails: 403 })).outcome).toBe('accepted');
    expect((await checkOf({}, 'wrong:key')).outcome).toMatchObject({ details: { reason: 'auth' } });
    expect((await checkOf({ quoteFails: 403, forbids: 'key' })).outcome).toMatchObject({
      details: { reason: 'auth' },
    });
  });
});
