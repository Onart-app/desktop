import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeCall } from '../../testing/agent-studio.ts';
import { useAgentPulse } from './agent-pulse.ts';

/** The clock at second `second` of the minute `fakeCall` stamps its calls in (`fakeCall(n)` ends at second n and 400 ms). */
const at = (second: number): Date =>
  new Date(`2026-10-19T10:00:${String(second).padStart(2, '0')}.000Z`);

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
  vi.setSystemTime(at(7));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the agent pulse', () => {
  it('changes for each new call row and not for a row it has heard (its outcome arriving)', () => {
    const pulse = useAgentPulse();
    pulse.note(fakeCall(5));
    expect(pulse.seq).toBe(1);
    pulse.note(fakeCall(5, { outcome: 'CANCELLED' }));
    expect(pulse.seq).toBe(1);
    pulse.note(fakeCall(6));
    expect(pulse.seq).toBe(2);
  });

  it('flashes nothing for calls that ended long ago, as a reconnect replays them, and still takes the newest as heard', () => {
    const pulse = useAgentPulse();
    vi.setSystemTime(at(30));
    // missed while the stream was down: they ended 11 to 25 s ago
    pulse.note(fakeCall(5));
    pulse.note(fakeCall(6));
    pulse.note(fakeCall(18));
    expect(pulse.seq).toBe(0);
    // a replay of the newest again changes nothing, and a call of now flashes
    pulse.note(fakeCall(18, { outcome: 'CANCELLED' }));
    expect(pulse.seq).toBe(0);
    pulse.note(fakeCall(29));
    expect(pulse.seq).toBe(1);
  });
});
