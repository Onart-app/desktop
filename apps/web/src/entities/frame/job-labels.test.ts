import { describe, expect, it } from 'vitest';

import { setLanguage, w } from '../../shared/i18n/index.ts';
import { formatDuration } from '../../shared/lib/index.ts';
import { fakeJob } from '../../testing/fake-gallery.ts';
import { jobCount, jobFailureWord, jobStateLabel, jobStateWord } from './job-labels.ts';

const idle = { paused: false, engineState: 'ready' } as const;
const progress = (step: number, steps: number) => ({ phase: 'running', step, steps }) as const;
const state = () => w().web.entities.frame.job.state;

describe('jobStateLabel', () => {
  it('shows the count while the engine counts steps', () => {
    const running = fakeJob({ state: 'running', progress: progress(12, 25) });
    expect(jobStateLabel(running, idle)).toBe(`${state().generating} 12 / 25`);
    expect(jobStateLabel(fakeJob({ state: 'running', progress: progress(50, 50) }), idle)).toBe(
      `${state().generating} 50 / 50`,
    );
  });

  it('never says a job that runs is loading its model: it holds its parts', () => {
    // the memory window's row says «працює» and the queue «Генерація»: a loader node or an engine reading of its own is not a load
    const loader = fakeJob({ state: 'running', progress: { phase: 'loading' } });
    expect(jobStateLabel(loader, idle)).toBe(state().generating);
    const starting = fakeJob({ state: 'starting' });
    expect(jobStateLabel(starting, { paused: false, engineState: 'loading' })).toBe(
      state().starting,
    );
    // a job that only waits is not the one loading
    expect(
      jobStateLabel(fakeJob({ state: 'queued' }), { paused: false, engineState: 'loading' }),
    ).toBe(state().queued);
  });

  it('says «пауза» for the jobs that wait, and keeps the running job moving', () => {
    const paused = { paused: true, engineState: 'ready' } as const;
    const running = fakeJob({ state: 'running', progress: progress(5, 10) });
    expect(jobStateLabel(running, paused)).toBe(`${state().generating} 5 / 10`);
    expect(jobStateLabel(fakeJob({ state: 'starting' }), paused)).toBe(state().starting);
    expect(jobStateLabel(fakeJob({ state: 'queued' }), paused)).toBe(state().paused);
    expect(jobStateLabel(fakeJob({ state: 'waiting_gpu' }), paused)).toBe(state().paused);
  });
});

describe('a procedure’s job that runs', () => {
  it('says its own act on the tile and on the queue row, and keeps the count beside it', () => {
    const cutout = fakeJob({
      state: 'running',
      mode: 'cutout',
      sourceFrameId: 'frm_0000000001',
      progress: progress(3, 10),
    });
    const act = w().web.entities.frame.job.acting.cutout;
    expect(jobStateLabel(cutout, idle)).toBe(`${act} 3 / 10`);
    expect(jobStateWord({ state: 'running', loading: false, procedure: 'cutout' }, idle)).toBe(act);
    expect(jobStateWord({ state: 'running', loading: false }, idle)).toBe(state().generating);
  });
});

describe('a frame whose room no wait will make', () => {
  it('says it does not fit in place of «чекає GPU», on the queue row and on the tile', () => {
    const room = { needMb: 1536, freeMb: 1128, holders: [], canOffload: false } as const;
    const noFit = fakeJob({
      state: 'waiting_gpu',
      waitingFor: { kind: 'room', room: { ...room, note: 'no-fit' } },
    });
    expect(jobStateLabel(noFit, idle)).toBe(state().noFit);
    expect(jobStateWord({ state: 'waiting_gpu', loading: false, noFit: true }, idle)).toBe(
      state().noFit,
    );
    const waits = fakeJob({ state: 'waiting_gpu', waitingFor: { kind: 'room', room } });
    expect(jobStateLabel(waits, idle)).toBe(state().waitingGpu);
  });
});

describe('a job whose model failed to load', () => {
  it('says the failure’s word on the queue row and on the tile, and only while it is not loading', () => {
    const failed = { ...idle, failure: 'failed to load' };
    expect(jobStateLabel(fakeJob({ state: 'waiting_model' }), failed)).toBe('failed to load');
    expect(jobStateWord({ state: 'waiting_model', loading: false }, failed)).toBe('failed to load');
    expect(jobStateWord({ state: 'waiting_model', loading: true }, failed)).toBe(
      state().modelLoading,
    );
    expect(jobStateWord({ state: 'queued', loading: false }, failed)).toBe(state().queued);
  });
});

describe('a job that failed stalled', () => {
  const stalled = {
    code: 'ENGINE_FAILED' as const,
    message: 'the engine worked on one step for 10 min with no word',
    details: { kind: 'stalled', minutes: 10 },
  };

  it('says one step ran for the minutes with no word, in uk and in en', async () => {
    for (const language of ['uk', 'en'] as const) {
      await setLanguage(language, [language]);
      const word = jobFailureWord(stalled);
      expect(word).toBe(w().web.entities.frame.job.failure.stalled(formatDuration(600)));
      expect(word).toContain('10');
      expect(word).not.toBe(w().web.entities.frame.job.failure.engineFailed);
    }
    await setLanguage('uk', ['uk-UA']);
  });
});

describe('jobCount', () => {
  it('is the step and the steps, the step capped, and null without steps', () => {
    expect(jobCount(fakeJob({ state: 'running' }))).toBeNull();
    expect(jobCount(fakeJob({ state: 'running', progress: { phase: 'loading' } }))).toBeNull();
    expect(jobCount(fakeJob({ state: 'running', progress: progress(12, 25) }))).toEqual({
      step: 12,
      steps: 25,
    });
    expect(jobCount(fakeJob({ state: 'running', progress: progress(30, 25) }))).toEqual({
      step: 25,
      steps: 25,
    });
  });
});
