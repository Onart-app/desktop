import { describe, expect, it } from 'vitest';
import { decideRecovery } from './recovery.ts';

import type { ErrorPayload } from '@onart/contracts';

const failed = (kind: string | undefined): ErrorPayload => ({
  code: 'ENGINE_FAILED',
  message: 'boom',
  ...(kind === undefined ? {} : { details: { kind } }),
});

describe('decideRecovery', () => {
  it('offloads the parts after an OOM and retries once; a CUDA error exits the engine; a missing part waits', () => {
    expect(decideRecovery({ error: failed('oom'), attempts: 1 })).toBe('offload');
    expect(decideRecovery({ error: failed('cuda'), attempts: 1 })).toBe('exit');
    expect(decideRecovery({ error: failed('not-loaded'), attempts: 1 })).toBe('wait');
  });

  it('fails an OOM the second time, and never retries a CUDA error', () => {
    expect(decideRecovery({ error: failed('oom'), attempts: 2 })).toBe('fail');
    expect(decideRecovery({ error: failed('cuda'), attempts: 2 })).toBe('exit');
  });

  it('exits the engine for one dropped under a running job, and fails one that cannot start', () => {
    const dropped: ErrorPayload = {
      code: 'ENGINE_UNAVAILABLE',
      message: 'the engine is not reachable',
    };
    expect(decideRecovery({ error: dropped, attempts: 1, ran: true })).toBe('exit');
    expect(decideRecovery({ error: dropped, attempts: 2, ran: true })).toBe('exit');
    expect(decideRecovery({ error: dropped, attempts: 1, ran: false })).toBe('fail');
    expect(decideRecovery({ error: dropped, attempts: 1 })).toBe('fail');
    const silent = { ...dropped, details: { kind: 'silent' } };
    expect(decideRecovery({ error: silent, attempts: 1, ran: true })).toBe('fail');
  });

  it('fails a stalled step without stopping the engine or running the job again', () => {
    expect(decideRecovery({ error: failed('stalled'), attempts: 1, ran: true })).toBe('fail');
  });

  it('does not retry any other failure', () => {
    expect(decideRecovery({ error: failed('other'), attempts: 1 })).toBe('fail');
    expect(decideRecovery({ error: failed(undefined), attempts: 1 })).toBe('fail');
    expect(
      decideRecovery({ error: { code: 'ENGINE_UNAVAILABLE', message: 'gone' }, attempts: 1 }),
    ).toBe('fail');
    expect(
      decideRecovery({
        error: { code: 'INTERNAL', message: 'x', details: { kind: 'oom' } },
        attempts: 1,
      }),
    ).toBe('fail');
  });
});
