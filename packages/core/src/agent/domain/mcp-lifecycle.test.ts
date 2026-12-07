import { describe, expect, it } from 'vitest';

import {
  MCP_CRASH_LIMIT,
  MCP_CRASH_WINDOW_MS,
  mcpBackoffMs,
  nextMcpState,
  recordMcpCrash,
} from './mcp-lifecycle.ts';

describe('nextMcpState', () => {
  it('walks off → starting → listening and back to off', () => {
    expect(nextMcpState('off', 'spawn')).toBe('starting');
    expect(nextMcpState('starting', 'listen')).toBe('listening');
    expect(nextMcpState('listening', 'stop')).toBe('off');
  });

  it('fails from off, starting and listening, and leaves a failure only by a spawn or a stop', () => {
    for (const state of ['off', 'starting', 'listening'] as const) {
      expect(nextMcpState(state, 'fail')).toBe('failed');
    }
    expect(nextMcpState('failed', 'spawn')).toBe('starting');
    expect(nextMcpState('failed', 'stop')).toBe('off');
    expect(nextMcpState('failed', 'listen')).toBe('failed');
  });

  it('puts a crashed server back to starting for its restart', () => {
    expect(nextMcpState('listening', 'spawn')).toBe('starting');
  });
});

describe('recordMcpCrash', () => {
  it('counts exits inside the window and flags the third', () => {
    const first = recordMcpCrash([], 1000);
    const second = recordMcpCrash(first.crashes, 2000);
    const third = recordMcpCrash(second.crashes, 3000);
    expect([first.tooMany, second.tooMany, third.tooMany]).toEqual([false, false, true]);
    expect(third.crashes).toHaveLength(MCP_CRASH_LIMIT);
  });

  it('forgets exits older than the window', () => {
    const old = recordMcpCrash([0, 1000], 0).crashes;
    const later = recordMcpCrash(old, MCP_CRASH_WINDOW_MS + 5000);
    expect(later.crashes).toEqual([MCP_CRASH_WINDOW_MS + 5000]);
    expect(later.tooMany).toBe(false);
  });
});

describe('mcpBackoffMs', () => {
  it('doubles from one second and stops at eight', () => {
    expect([1, 2, 3, 4, 5, 9].map(mcpBackoffMs)).toEqual([1000, 2000, 4000, 8000, 8000, 8000]);
    expect(mcpBackoffMs(0)).toBe(1000);
  });
});
