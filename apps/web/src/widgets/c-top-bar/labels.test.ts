import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import {
  llmNote,
  llmStateWord,
  queueHeadWord,
  queueIcon,
  queueLabel,
  queuePill,
} from './labels.ts';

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
const task = (state: LlmTask['state'], id = 'llm_0000000001'): LlmTask => ({
  id: id as LlmTask['id'],
  kind: 'prompt',
  state,
  label: 'make it warmer',
  author: 'user',
  createdAt: '2026-10-18T10:00:00.000Z',
  ...(state === 'waiting' ? {} : { startedAt: '2026-10-18T10:00:01.000Z' }),
});
const withLlm = (...llm: LlmTask[]): QueueStatus => ({ ...idle, llm });
const queueWords = () => w().web.widgets.cTopBar.queue;
const llmWords = () => w().web.widgets.cTopBar.llm;
const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

describe('the queue pill: an icon and a number', () => {
  it('is dimmed with no number when the queue is empty', () => {
    expect(queuePill(idle)).toEqual({ count: null, lit: false });
    // a model on its way into memory is the memory pill's, not the queue's
    expect(queuePill({ ...idle, warming: 'stub' })).toEqual({ count: null, lit: false });
  });

  it('is white with the count of frames queued: the running one and the waiting', () => {
    expect(queuePill({ ...idle, queued: 3 })).toEqual({ count: 3, lit: true });
    expect(queuePill({ ...idle, running: 'job_0000000001' })).toEqual({ count: 1, lit: true });
    expect(queuePill({ ...idle, running: 'job_0000000001', queued: 5 })).toEqual({
      count: 6,
      lit: true,
    });
    // frames that wait for the GPU or for a model are in the queue too: the number is the window's count
    expect(queuePill({ ...idle, waitingGpu: 2, waitingModel: 4 })).toEqual({ count: 6, lit: true });
    // a pause hides nothing that waits
    expect(queuePill({ ...idle, paused: true, queued: 2 })).toEqual({ count: 2, lit: true });
  });

  it('lights the icon for a call to the local LLM, with no number: it is not a frame', () => {
    expect(queuePill(withLlm(task('running')))).toEqual({ count: null, lit: true });
    expect(queuePill(withLlm(task('waiting')))).toEqual({ count: null, lit: true });
  });
});

describe('the queue’s words (the sheet’s head and the pill’s tooltip)', () => {
  it('counts a spell’s frames in the head: done of those not cancelled', () => {
    const spell = {
      startedAt: '2026-10-18T10:00:00.000Z',
      total: 24,
      done: 7,
      failed: 2,
      cancelled: 0,
    };
    expect(queueLabel({ ...idle, running: 'job_0000000001', queued: 3, spell })).toBe(
      `${w().common.generation} | 7 / 24`,
    );
    expect(queueLabel({ ...idle, paused: true, running: 'job_0000000001', spell })).toBe(
      `${queueWords().paused} | 7 / 24`,
    );
    expect(queueLabel({ ...idle, waitingModel: 1, spell })).toBe(
      `${queueWords().waitingModel} | 7 / 24`,
    );
    expect(queueLabel({ ...idle, waitingGpu: 1, spell })).toBe(
      `${queueWords().waitingGpu} | 7 / 24`,
    );
    expect(
      queueLabel({ ...idle, running: 'job_0000000001', spell: { ...spell, cancelled: 10 } }),
    ).toBe(`${w().common.generation} | 7 / 14`);
  });
});

describe('the local LLM in the queue', () => {
  it('says «пише промт» while a call runs and «чекає GPU» while calls only wait', () => {
    const writes = w().web.entities.memory.row.writes;
    expect(llmNote(idle)).toBeNull();
    expect(llmNote(withLlm(task('running')))).toBe(writes);
    expect(llmNote(withLlm(task('running'), task('waiting', 'llm_0000000002')))).toBe(writes);
    expect(llmNote(withLlm(task('waiting')))).toBe(w().web.entities.frame.job.state.waitingGpu);
  });

  it('says nothing during the cool-down, and reads «Промт із зображення» as a frame being read', () => {
    const queued = w().web.entities.frame.job.state.queued;
    expect(llmNote(withLlm(task('releasing')))).toBeNull();
    expect(llmStateWord({ kind: 'describe', state: 'running' })).toBe(llmWords().describing);
    expect(llmStateWord({ kind: 'load', state: 'running' })).toBe(llmWords().loading);
    expect(llmStateWord({ kind: 'load', state: 'waiting' })).toBe(queued);
    expect(llmStateWord({ kind: 'prompt', state: 'releasing' })).toBe(llmWords().releasing);
    // a waiting call says what the frames under it say: they wait for the same lane
    expect(llmStateWord({ kind: 'prompt', state: 'waiting' })).toBe(queued);
  });

  it('drops the queue word when only the LLM is busy, and keeps it when frames are in the queue', () => {
    expect(queueLabel(idle)).toBe(queueWords().empty);
    expect(queueLabel(withLlm(task('running')))).toBe('');
    expect(queueLabel(withLlm(task('waiting')))).toBe('');
    const spell = {
      startedAt: '2026-10-18T10:00:00.000Z',
      total: 1,
      done: 0,
      failed: 0,
      cancelled: 0,
    };
    expect(queueLabel({ ...withLlm(task('waiting')), running: 'job_0000000001', spell })).toBe(
      `${w().common.generation} | 0 / 1`,
    );
    // the cool-down has no note, so the plain word stays
    expect(queueLabel(withLlm(task('releasing')))).toBe(queueWords().empty);
  });

  it('gives the queue sheet’s head the queue’s words, and the LLM’s note when that is all there is', () => {
    expect(queueHeadWord(idle)).toBe(queueLabel(idle));
    expect(queueHeadWord({ ...idle, queued: 3 })).toBe(queueLabel({ ...idle, queued: 3 }));
    expect(queueHeadWord(withLlm(task('running')))).toBe(
      capital(w().web.entities.memory.row.writes),
    );
    expect(queueHeadWord(withLlm(task('waiting')))).toBe(
      capital(w().web.entities.frame.job.state.waitingGpu),
    );
  });
});

describe('the queue pill’s icon by the queue’s state', () => {
  it('rests while nothing runs or waits, works while a frame runs or waits, and is paused over both', () => {
    expect(queueIcon(idle, false)).toBe('queue-idle');
    expect(queueIcon({ ...idle, queued: 2 }, false)).toBe('queue-running');
    expect(queueIcon({ ...idle, waitingGpu: 1 }, false)).toBe('queue-running');
    expect(queueIcon({ ...idle, paused: true }, false)).toBe('queue-paused');
    expect(queueIcon({ ...idle, paused: true, queued: 2 }, false)).toBe('queue-paused');
  });
});
