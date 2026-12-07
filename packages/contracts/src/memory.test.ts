import { describe, expect, it } from 'vitest';

import { canUnload } from './memory.ts';

describe('canUnload', () => {
  it.each([
    ['a loaded part nothing uses', { state: 'loaded', use: null }, { ok: true }],
    [
      'a part a job holds',
      { state: 'loaded', use: { kind: 'job', jobId: 'job_0123456789', loras: 0 } },
      { ok: false, reason: 'in-use' },
    ],
    [
      'a part the LLM holds',
      { state: 'loaded', use: { kind: 'llm', taskId: 'llm_0123456789', doing: 'read' } },
      { ok: false, reason: 'in-use' },
    ],
    ['a part that is loading', { state: 'loading', use: null }, { ok: false, reason: 'busy' }],
    ['a part that is unloading', { state: 'unloading', use: null }, { ok: false, reason: 'busy' }],
  ] as const)('judges %s', (_name, part, verdict) => {
    expect(canUnload(part)).toEqual(verdict);
  });
});
