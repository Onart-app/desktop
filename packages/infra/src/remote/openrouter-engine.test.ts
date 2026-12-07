import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeImageTranscoder } from '../files/image-transcoder.ts';
import { makeOpenRouterClient } from './openrouter-client.ts';
import { makeOpenRouterEngine } from './openrouter-engine.ts';
import { startFakeOpenRouter } from './testing/fake-openrouter-server.ts';

import type { EngineJob } from '@onart/contracts';
import type { Engine, EngineProgress } from '@onart/core';
import type { FakeOpenRouter, FakeOpenRouterBehavior } from './testing/fake-openrouter-server.ts';

type EngineResult = Awaited<ReturnType<Engine['run']>>;

let dir: string;
let fake: FakeOpenRouter | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-openrouter-engine-'));
});
afterEach(async () => {
  await fake?.close();
  fake = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const JOB: EngineJob = {
  jobId: 'job_0000000001',
  engine: 'openrouter',
  payload: { endpoint: 'bytedance-seed/seedream-5-0-pro', input: { prompt: 'a coin' } },
  inputs: [],
};

/** One call over a fake that answers `behavior`: how it ended, what it reported and the calls the fake saw. */
const callWith = async (behavior: FakeOpenRouterBehavior) => {
  fake = await startFakeOpenRouter({ behave: () => behavior });
  const held = fake;
  const engine = makeOpenRouterEngine({
    engineDir: dir,
    client: makeOpenRouterClient({
      baseUrl: held.baseUrl,
      key: () => held.key,
      fetch,
      sleep: () => Promise.resolve(),
    }),
    transcoder: makeImageTranscoder(),
  });
  const progress: EngineProgress[] = [];
  const outcome: { result?: EngineResult; error?: unknown } = await engine
    .run(JOB, new AbortController().signal, (next) => progress.push(next))
    .then(
      (result) => ({ result }),
      (error: unknown) => ({ error }),
    );
  return { ...outcome, progress, held };
};

describe('a call to OpenRouter', () => {
  it.each([
    [{ kind: 'status', status: 401 }, 'auth'],
    [{ kind: 'status', status: 402 }, 'balance'],
    [{ kind: 'status', status: 403 }, 'refused'],
    [{ kind: 'status', status: 408 }, 'timeout'],
    [{ kind: 'status', status: 429 }, 'rate-limit'],
    [{ kind: 'status', status: 502 }, 'unreachable'],
    [{ kind: 'status', status: 503 }, 'unreachable'],
    [{ kind: 'error-body', code: 402 }, 'balance'],
  ] as const)(
    'fails for %j as `%s` and is sent once, the provider’s own answer meaning nothing was charged',
    async (behavior, reason) => {
      const { error, held, progress } = await callWith(behavior);

      expect(error).toMatchObject({
        code: 'PROVIDER_FAILED',
        details: { provider: 'openrouter', reason },
      });
      expect(held.calls).toHaveLength(1);
      expect(progress.at(-1)).toEqual({ phase: 'running', notCharged: true });
    },
  );

  it('reports an id of its own when no answer came, so the call that may have been charged is recorded, and still sends once', async () => {
    const { error, held, progress } = await callWith({ kind: 'drop' });

    expect(error).toMatchObject({ code: 'PROVIDER_FAILED', details: { reason: 'unreachable' } });
    expect(held.calls).toHaveLength(1);
    expect(progress.some((one) => one.requestId?.startsWith('openrouter-') === true)).toBe(true);
  });

  it.each([['ok'], ['url']] as const)(
    'files the picture as a PNG when the answer holds it as `%s`, with the provider’s id of the call, fetched with no key',
    async (kind) => {
      const { result, held, error } = await callWith({ kind });

      expect(error).toBeUndefined();
      expect(result?.used?.requestId).toBe('gen-1');
      expect(existsSync(result?.outputs[0]?.path ?? '')).toBe(true);
      const pictures = held.requests.filter((request) => request.path.startsWith('/files/'));
      expect(pictures.every((request) => request.authorization === undefined)).toBe(true);
      expect(pictures).toHaveLength(kind === 'url' ? 1 : 0);
    },
  );
});
