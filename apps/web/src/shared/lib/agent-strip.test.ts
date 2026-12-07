import { effectScope } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAgentStrip } from './agent-strip.ts';

import type { EffectScope } from 'vue';
import type { AgentStrip, AgentStripOptions } from './agent-strip.ts';
import type { AgentActivityEvent, AgentActivitySource } from './shell-bridge.ts';

/** A source a test pushes requests into, counting who still listens. */
const fakeSource = () => {
  const listeners = new Set<(event: AgentActivityEvent) => void>();
  const source: AgentActivitySource = (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const push = (ttlSec = 20, name = 'tester'): void => {
    for (const listener of listeners) {
      listener({ name, at: Date.now(), ttlSec, call: 'POST /eval' });
    }
  };
  return { source, push, listening: () => listeners.size };
};

let scope = effectScope();
afterEach(() => {
  scope.stop();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'onartShell');
});
beforeEach(() => {
  scope = effectScope();
  vi.useFakeTimers();
});

/** Runs `useAgentStrip` in an effect scope the test stops, the way a component's setup does. */
const inScope = (target: EffectScope, options?: AgentStripOptions): AgentStrip => {
  const strip = target.run(() => useAgentStrip(options));
  if (strip === undefined) {
    throw new Error('the scope is stopped');
  }
  return strip;
};

const start = (source: AgentActivitySource | undefined): AgentStrip => inScope(scope, { source });

describe('useAgentStrip phases', () => {
  it('is off until a request, lights on, fades over the second half of the lease and goes at the TTL', () => {
    const { source, push } = fakeSource();
    const strip = start(source);
    expect(strip.phase.value).toBe('off');

    push(20, 'coder-1');
    expect(strip.phase.value).toBe('on');
    expect(strip.name.value).toBe('coder-1');
    expect(strip.fadeMs.value).toBe(10_000);

    vi.advanceTimersByTime(9_999);
    expect(strip.phase.value).toBe('on');
    vi.advanceTimersByTime(1);
    expect(strip.phase.value).toBe('fade');
    vi.advanceTimersByTime(9_999);
    expect(strip.phase.value).toBe('fade');
    vi.advanceTimersByTime(1);
    expect(strip.phase.value).toBe('off');
    expect(strip.name.value).toBe('');
  });

  it('a new request while fading lights it again for a whole new TTL', () => {
    const { source, push } = fakeSource();
    const strip = start(source);
    push();
    vi.advanceTimersByTime(15_000);
    expect(strip.phase.value).toBe('fade');

    push(20, 'tester-2');
    expect(strip.phase.value).toBe('on');
    expect(strip.name.value).toBe('tester-2');
    vi.advanceTimersByTime(19_999);
    expect(strip.phase.value).toBe('fade');
    vi.advanceTimersByTime(1);
    expect(strip.phase.value).toBe('off');
  });

  it('follows the lit time the shell sends', () => {
    const { source, push } = fakeSource();
    const strip = start(source);
    push(4);
    expect(strip.fadeMs.value).toBe(2_000);
    vi.advanceTimersByTime(4_000);
    expect(strip.phase.value).toBe('off');
  });

  it('stops listening and cancels its timers with the scope', () => {
    const { source, push, listening } = fakeSource();
    const own = effectScope();
    const strip = inScope(own, { source });
    push();
    expect(listening()).toBe(1);
    own.stop();
    expect(listening()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(strip.phase.value).toBe('on');
  });

  it('stays off with no source (a browser, a release app)', () => {
    const strip = start(undefined);
    vi.advanceTimersByTime(60_000);
    expect(strip.phase.value).toBe('off');
  });

  it('finds the shell’s source itself: only when the shell says the agent API runs', () => {
    const pushes: ((event: AgentActivityEvent) => void)[] = [];
    const bridge = {
      startDrag: () => Promise.resolve({ ok: true }),
      reveal: () => Promise.resolve({ ok: true }),
      pickFolder: () => Promise.resolve(null),
      agent: true,
      onAgentActivity: (listener: (event: AgentActivityEvent) => void) => {
        pushes.push(listener);
        return () => undefined;
      },
    };
    Reflect.set(window, 'onartShell', bridge);
    const strip = inScope(scope);
    pushes[0]?.({ name: 'x', at: 1, ttlSec: 20, call: 'GET /shot' });
    expect(strip.phase.value).toBe('on');
  });
});
