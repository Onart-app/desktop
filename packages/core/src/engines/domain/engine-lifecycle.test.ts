import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_RESTART_POLICY,
  decideAfterExit,
  enginePortCandidates,
  nextEngineState,
} from './engine-lifecycle.ts';

describe('nextEngineState', () => {
  it('walks start → ready → stop → stopped', () => {
    expect(nextEngineState('stopped', 'start')).toBe('starting');
    expect(nextEngineState('starting', 'ready')).toBe('ready');
    expect(nextEngineState('ready', 'stop')).toBe('stopping');
    expect(nextEngineState('stopping', 'exited')).toBe('stopped');
  });

  it('fails on a crash while starting or ready, and starts again from failed', () => {
    expect(nextEngineState('starting', 'crashed')).toBe('failed');
    expect(nextEngineState('ready', 'crashed')).toBe('failed');
    expect(nextEngineState('failed', 'start')).toBe('starting');
  });

  it('throws INTERNAL on an event the state does not take', () => {
    expect(() => nextEngineState('stopped', 'ready')).toThrow(AppError);
    expect(() => nextEngineState('stopping', 'start')).toThrow(/not allowed/);
  });
});

describe('enginePortCandidates', () => {
  it('lists 9241…9249', () => {
    expect(enginePortCandidates(9241)).toEqual([
      9241, 9242, 9243, 9244, 9245, 9246, 9247, 9248, 9249,
    ]);
  });

  it('never offers 9223–9232', () => {
    expect(enginePortCandidates(9220)).toEqual([9220, 9221, 9222]);
  });
});

describe('decideAfterExit', () => {
  const now = 1_000_000_000;

  it('treats exit 2 as a refusal', () => {
    expect(decideAfterExit(2, [], now)).toEqual({ action: 'refused' });
  });

  it('restarts with a doubling back-off', () => {
    expect(decideAfterExit(1, [], now)).toEqual({ action: 'restart', delayMs: 1000 });
    expect(decideAfterExit(null, [now - 1000], now)).toEqual({ action: 'restart', delayMs: 2000 });
  });

  it('gives up after three restarts in ten minutes, and forgets older ones', () => {
    const recent = [now - 3000, now - 2000, now - 1000];
    expect(decideAfterExit(1, recent, now)).toEqual({ action: 'give-up', restarts: 3 });
    const old = recent.map((at) => at - DEFAULT_RESTART_POLICY.windowMs);
    expect(decideAfterExit(1, old, now)).toEqual({ action: 'restart', delayMs: 1000 });
  });
});
