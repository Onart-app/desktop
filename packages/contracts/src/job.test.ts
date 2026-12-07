import { describe, expect, it } from 'vitest';

import {
  JobSchema,
  framesOf,
  progressFraction,
  promptLine,
  QueueStatusSchema,
  queueHasWork,
  spellFraction,
} from './job.ts';

describe('promptLine', () => {
  it('takes the first non-empty line with its whitespace collapsed', () => {
    expect(promptLine('\n  a   red\tfox \nsecond line')).toBe('a red fox');
    expect(promptLine('   ')).toBe('');
    expect(promptLine(undefined)).toBe('');
  });

  it('cuts a long line at a word to at most 60 characters with a «…»', () => {
    const line = promptLine(`${'word '.repeat(30)}end`);
    expect(line.length).toBeLessThanOrEqual(60);
    expect(line.endsWith('word…')).toBe(true);
    expect(promptLine('x'.repeat(100))).toHaveLength(60);
  });

  it('is what a job may carry as its prompt', () => {
    const job = {
      id: 'job_0123456789',
      turnId: 'trn_0123456789',
      projectId: 'prj_0123456789',
      threadId: 'thr_0123456789',
      author: 'user',
      model: 'stub',
      mode: 'txt2img',
      seed: 1,
      state: 'queued',
      priority: 10,
      attempts: 0,
      createdAt: '2026-10-19T10:00:00.000Z',
    };
    expect(JobSchema.safeParse({ ...job, prompt: 'a red fox' }).success).toBe(true);
    expect(JobSchema.safeParse({ ...job, prompt: 'x'.repeat(61) }).success).toBe(false);
  });
});

describe('queueHasWork', () => {
  const idle = QueueStatusSchema.parse({ paused: false, running: null, queued: 0, waitingGpu: 0 });
  const call = {
    id: 'llm_0123456789',
    kind: 'prompt',
    state: 'releasing',
    label: 'warmer',
    author: 'user',
    createdAt: '2026-10-18T10:00:00.000Z',
  } as const;

  it('is false for an idle queue and true for a job that runs or waits', () => {
    expect(queueHasWork(idle)).toBe(false);
    expect(queueHasWork({ ...idle, running: 'job_0123456789' })).toBe(true);
    expect(queueHasWork({ ...idle, queued: 1 })).toBe(true);
    expect(queueHasWork({ ...idle, waitingGpu: 1 })).toBe(true);
  });

  it('counts a call to the LLM in any state, a cool-down too', () => {
    expect(queueHasWork({ ...idle, llm: [call] })).toBe(true);
    expect(queueHasWork({ ...idle, llm: [{ ...call, state: 'waiting' }] })).toBe(true);
  });
});

describe('the spell’s bar', () => {
  const spell = {
    startedAt: '2026-01-01T00:00:00.000Z',
    total: 24,
    done: 3,
    failed: 1,
    cancelled: 16,
  };

  it('counts the frames that were not cancelled and fills the bar with the ended ones and the running share', () => {
    expect(framesOf(spell)).toBe(8);
    expect(spellFraction(spell, 0)).toBe(0.5);
    expect(spellFraction(spell, 0.5)).toBe(0.5625);
    expect(spellFraction({ ...spell, cancelled: 24 }, 0.5)).toBe(0);
    expect(spellFraction({ ...spell, done: 8 }, 0.9)).toBe(1);
  });

  it('reads a job’s fraction only while its engine counts steps, capped at 1', () => {
    const progress = (step: number, steps: number) =>
      ({ progress: { phase: 'running', step, steps } }) as const;
    expect(progressFraction({})).toBeNull();
    expect(progressFraction({ progress: { phase: 'loading' } })).toBeNull();
    expect(progressFraction(progress(25, 50))).toBe(0.5);
    expect(progressFraction(progress(60, 50))).toBe(1);
  });
});
