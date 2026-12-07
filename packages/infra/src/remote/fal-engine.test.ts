import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeImageTranscoder } from '../files/image-transcoder.ts';
import { FAL_DEADLINE_MS, makeFalClient } from './fal-client.ts';
import { makeFalEngine } from './fal-engine.ts';
import { startFakeFal } from './testing/fake-fal-server.ts';

import type { EngineJob } from '@onart/contracts';
import type { EngineProgress } from '@onart/core';
import type { FakeFal, FakeFalOptions } from './testing/fake-fal-server.ts';

let dir: string;
let fal: FakeFal | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-fal-'));
});
afterEach(async () => {
  await fal?.close();
  fal = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const JOB: EngineJob = {
  jobId: 'job_0000000001',
  engine: 'fal',
  payload: { endpoint: 'fal-ai/flux/dev', input: { prompt: 'a coin', seed: 77 } },
  inputs: [],
};

/** A fake clock the engine's waits advance by a minute each, so a deadline passes in a few polls. */
const fakeTime = (blocking: boolean) => {
  let now = 0;
  return {
    now: () => now,
    sleep: (_ms: number, signal: AbortSignal): Promise<void> => {
      const cancelled = new AppError('CANCELLED', 'the job was cancelled');
      if (signal.aborted) {
        return Promise.reject(cancelled);
      }
      if (blocking) {
        // a wait that ends only with the abort: the engine is parked between two reads of the status
        return new Promise<void>((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              reject(cancelled);
            },
            { once: true },
          );
        });
      }
      now += 60_000;
      return Promise.resolve();
    },
  };
};

/** The engine over a fake fal; `key` is what the studio holds (the fake's by default). */
const setup = async (options: FakeFalOptions = {}, key?: string, blocking = false) => {
  fal = await startFakeFal(options);
  const time = fakeTime(blocking);
  const held = fal;
  const client = makeFalClient({
    baseUrl: held.baseUrl,
    key: () => key ?? held.key,
    fetch,
    sleep: time.sleep,
  });
  const engine = makeFalEngine({
    engineDir: dir,
    client,
    transcoder: makeImageTranscoder(),
    ...time,
  });
  return { engine, fal: held };
};

const run = (
  engine: Awaited<ReturnType<typeof setup>>['engine'],
  signal = new AbortController().signal,
) => {
  const progress: EngineProgress[] = [];
  const result = engine.run(JOB, signal, (step) => {
    progress.push(step);
  });
  return { result, progress };
};

const failureOf = async (promise: Promise<unknown>): Promise<AppError> => {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

const filesInOutput = (): string[] => {
  try {
    return readdirSync(join(dir, 'output', 'onart'));
  } catch {
    return [];
  }
};

describe('the fal engine over the fake fal server', () => {
  it('submits once, waits for the end, fetches the picture at once and files it as a PNG with the seed and the request id', async () => {
    const { engine, fal: server } = await setup({ behave: () => ({ kind: 'ok', polls: 2 }) });

    const { result, progress } = run(engine);
    const done = await result;

    expect(server.submits).toEqual([{ endpoint: 'fal-ai/flux/dev', input: JOB.payload.input }]);
    expect(done.used).toEqual({ seed: 77, requestId: 'req-1' });
    const [output] = done.outputs;
    expect(output).toMatchObject({ folder: 'output' });
    const bytes = readFileSync(output?.path ?? '');
    expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG'); // the provider sent a JPEG
    expect(progress.at(-1)).toEqual({ phase: 'running', requestId: 'req-1' });
    expect(
      server.requests.every(
        (one) => one.path === '/files/req-1.jpg' || one.authorization === `Key ${server.key}`,
      ),
    ).toBe(true);
    expect(
      server.requests.find((one) => one.path.startsWith('/files/'))?.authorization,
    ).toBeUndefined();
  });

  it.each([
    ['auth', 'auth'],
    ['balance', 'balance'],
    ['rate-limit', 'rate-limit'],
    ['unreachable', 'unreachable'],
    ['drop', 'unreachable'],
    ['refused', 'refused'],
    ['content', 'refused'],
    ['other', 'other'],
  ] as const)(
    'fails a %s answer as PROVIDER_FAILED %s, after exactly one submit',
    async (kind, reason) => {
      const { engine, fal: server } = await setup({ behave: () => ({ kind }) });

      const error = await failureOf(run(engine).result);

      expect(error).toMatchObject({
        code: 'PROVIDER_FAILED',
        details: { provider: 'fal', reason },
      });
      expect(server.submits).toHaveLength(1);
      expect(filesInOutput()).toEqual([]); // a flagged (black) picture is never filed
      expect(JSON.stringify(error.toPayload())).not.toContain(server.key);
    },
  );

  it('keeps a provider line to one line of at most 200 characters, never the request', async () => {
    const { engine } = await setup({ behave: () => ({ kind: 'balance' }) });

    const error = await failureOf(run(engine).result);

    expect(error.details?.message).toBe('User is locked. Reason: Exhausted balance.');
  });

  it('fails with timeout once the deadline passes, asks the provider to cancel and never submits again', async () => {
    const { engine, fal: server } = await setup({ behave: () => ({ kind: 'hold' }) });

    const error = await failureOf(run(engine).result);

    expect(error).toMatchObject({ details: { reason: 'timeout' } });
    expect(FAL_DEADLINE_MS).toBe(600_000);
    expect(server.submits).toHaveLength(1);
    expect(server.cancelled).toEqual(['req-1']);
  });

  it('aborts the wait on a cancel and calls the provider’s cancel, with one submit', async () => {
    const { engine, fal: server } = await setup(
      { behave: () => ({ kind: 'hold' }) },
      undefined,
      true,
    );
    const abort = new AbortController();
    const { result } = run(engine, abort.signal);

    await server.submitted(1);
    await waitFor(
      () => server.requests.some((one) => one.path.endsWith('/status')),
      'the first read of the status',
    );
    abort.abort();

    await expect(result).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(server.cancelled).toEqual(['req-1']);
    expect(server.submits).toHaveLength(1);
  });

  it('lets a cancel that comes during the submit wait for its answer, then cancels that request at the provider', async () => {
    const { engine, fal: server } = await setup({
      holdSubmit: true,
      behave: () => ({ kind: 'hold' }),
    });
    const abort = new AbortController();
    const { result } = run(engine, abort.signal);

    await server.submitted(1);
    abort.abort();
    server.answerSubmits();

    await expect(result).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(server.cancelled).toEqual(['req-1']);
    expect(server.submits).toHaveLength(1);
  });

  it.each([
    ['status cut off', { dropStatusReads: 2 }],
    ['status answered 502', { failStatusReads: 2 }],
  ] as const)(
    'tries a read again when the provider is unreachable (%s), and still sends one submit',
    async (_name, options) => {
      const { engine, fal: server } = await setup(options);

      const done = await run(engine).result;

      expect(done.used?.requestId).toBe('req-1');
      expect(server.submits).toHaveLength(1);
    },
  );

  it.each(['refused', 'content', 'other'] as const)(
    'keeps the request id in the details of a %s failure after the submit',
    async (kind) => {
      const { engine } = await setup({ behave: () => ({ kind }) });

      const error = await failureOf(run(engine).result);

      expect(error).toMatchObject({
        code: 'PROVIDER_FAILED',
        details: { provider: 'fal', requestId: 'req-1' },
      });
    },
  );

  it('reads the key at every use, refuses with no key before any request, and never sends it to the picture', async () => {
    const { engine, fal: server } = await setup({}, '');

    const error = await failureOf(run(engine).result);

    expect(error).toMatchObject({ details: { reason: 'auth' } });
    expect(server.requests).toEqual([]);
  });

  it('refuses a wrong key at the provider as auth, and never runs a procedure or a job of the anonymous session', async () => {
    const wrong = await setup({}, 'not-the-key');
    expect(await failureOf(run(wrong.engine).result)).toMatchObject({
      details: { reason: 'auth' },
    });
    await fal?.close();

    const { engine, fal: server } = await setup();
    const session = engine.run(
      { ...JOB, session: true },
      new AbortController().signal,
      () => undefined,
    );
    await expect(session).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'cloud-not-for-session' },
    });
    await expect(
      engine.postProcess({} as never, new AbortController().signal, () => undefined),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'remote-model' } });
    expect(server.requests).toEqual([]);
    expect(engine.state()).toEqual({ kind: 'fal', state: 'stopped', model: null });
  });
});
