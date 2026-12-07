import { describe, expect, it } from 'vitest';

import { downloadsDot, queueDot } from './bar-dot.ts';

import type { LlmTask, QueueStatus } from '@onart/contracts';

const idle = {
  paused: false,
  running: null,
  queued: 0,
  waitingGpu: 0,
  llm: [],
  loaded: [],
  warming: null,
  waitingModel: 0,
  spell: null,
  turns: [],
} as QueueStatus;
const none = { count: 0, failed: 0 };
const call = (state: LlmTask['state']): LlmTask => ({
  id: 'llm_0000000001',
  kind: 'prompt',
  state,
  label: 'x',
  author: 'user',
  createdAt: '2026-10-18T10:00:00.000Z',
});

describe('the queue’s dot', () => {
  it('has none while the list is empty', () => {
    expect(queueDot({ queue: idle, finished: none })).toBeNull();
    expect(queueDot({ queue: undefined, finished: none })).toBeNull();
  });

  it('is grey while the list holds only finished records, red when one of them failed', () => {
    expect(queueDot({ queue: idle, finished: { count: 2, failed: 0 } })).toBe('finished');
    expect(queueDot({ queue: idle, finished: { count: 2, failed: 1 } })).toBe('failed');
  });

  it('is lit while a job runs, whatever else is listed', () => {
    const queue = { ...idle, running: 'job_0000000001', queued: 3 } as QueueStatus;
    expect(queueDot({ queue, finished: { count: 4, failed: 1 } })).toBe('moving');
  });

  it('is lit while a call to the local LLM runs', () => {
    expect(queueDot({ queue: { ...idle, llm: [call('running')] }, finished: none })).toBe('moving');
  });

  it.each([
    ['a pause', { ...idle, paused: true, queued: 2 }],
    ['a held GPU lane', { ...idle, waitingGpu: 1 }],
    ['a model on its way', { ...idle, waitingModel: 1 }],
    ['jobs the lane has not taken yet', { ...idle, queued: 1 }],
    ['a call that only waits', { ...idle, llm: [call('waiting')] }],
  ])('blinks when work is listed and nothing moves: %s', (_name, queue) => {
    expect(queueDot({ queue, finished: none })).toBe('standing');
  });
});

describe('the downloads’ dot (the same mechanic)', () => {
  it('is lit while the bytes move, blinks when they stand still, and is none with nothing to download', () => {
    expect(downloadsDot(true, false)).toBe('moving');
    expect(downloadsDot(true, true)).toBe('standing');
    expect(downloadsDot(false, false)).toBeNull();
  });

  it('turns red when only a failed file is left, and gives way to the bytes moving', () => {
    expect(downloadsDot(false, false, true)).toBe('failed');
    expect(downloadsDot(true, false, true)).toBe('moving');
  });
});
