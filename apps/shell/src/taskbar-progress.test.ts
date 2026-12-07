import { describe, expect, it } from 'vitest';

import { TASKBAR_POLL_MS, startTaskbarProgress, taskbarProgressOf } from './taskbar-progress.ts';
import { fakeClock } from './testing/fakes-clock.ts';
import { fakeApi, settleFully, statusOf } from './testing/fakes-tray.ts';
import { fakeWindow } from './testing/fakes-window.ts';
import { secureWebPreferences } from './guards.ts';

import type { SystemStatus } from '@onart/contracts';

const SPELL = {
  startedAt: '2026-11-06T10:00:00.000Z',
  total: 10,
  done: 3,
  failed: 1,
  cancelled: 0,
} as const;
const JOB = 'job_0123456789' as const;

const queue = (over: Partial<SystemStatus['queue']> = {}): SystemStatus['queue'] =>
  statusOf({ running: JOB, spell: SPELL, ...over }).queue;

describe('the progress of a queue', () => {
  it('fills with the frames that ended and the share of the running one, of those not cancelled', () => {
    expect(taskbarProgressOf(queue(), 0.5)).toEqual({ fraction: 0.45, paused: false });
    const cleared = queue({ spell: { ...SPELL, total: 24, done: 7, failed: 0, cancelled: 17 } });
    expect(taskbarProgressOf(cleared, 0)).toEqual({ fraction: 1, paused: false });
  });

  it('is held while the queue is paused', () => {
    expect(taskbarProgressOf(queue({ paused: true, running: null }), 0)).toEqual({
      fraction: 0.4,
      paused: true,
    });
  });

  it('only moves while the frames wait for a model or the GPU and none has ended', () => {
    const waiting = queue({ running: null, queued: 1, spell: { ...SPELL, done: 0, failed: 0 } });
    expect(taskbarProgressOf(waiting, 0)).toBe('indeterminate');
  });

  it('only moves for a call to the helper, and shows nothing when nothing is left', () => {
    const call = {
      kind: 'prompt',
      state: 'running',
    } as unknown as SystemStatus['queue']['llm'][number];
    expect(taskbarProgressOf(queue({ spell: null, running: null, llm: [call] }), 0)).toBe(
      'indeterminate',
    );
    expect(taskbarProgressOf(queue({ spell: null, running: null }), 0)).toBe('none');
    expect(taskbarProgressOf(queue({ spell: { ...SPELL, total: 5, cancelled: 5 } }), 0)).toBe(
      'none',
    );
  });
});

describe('the taskbar button', () => {
  const world = () => {
    const clock = fakeClock();
    const api = fakeApi();
    const window = fakeWindow({
      title: 't',
      width: 1,
      height: 1,
      webPreferences: secureWebPreferences('p'),
    });
    const stop = startTaskbarProgress({ window, api, clock });
    const poll = async (): Promise<void> => {
      clock.advance(TASKBAR_POLL_MS);
      await settleFully();
    };
    return { api, window, poll, stop };
  };

  it('follows the running job, and goes when the work is done', async () => {
    const { api, window, poll } = world();
    await poll();
    expect(window.progress).toEqual([]);
    api.statusAnswer = statusOf({ running: JOB, spell: SPELL });
    api.fractions.set(JOB, 0.5);
    await poll();
    api.fractions.set(JOB, 0.75);
    await poll();
    api.statusAnswer = statusOf();
    await poll();
    expect(window.progress).toEqual([
      { fraction: 0.45, paused: false },
      { fraction: 0.475, paused: false },
      'none',
    ]);
  });

  it('draws a change once, not at every look', async () => {
    const { api, window, poll } = world();
    api.statusAnswer = statusOf({ running: JOB, spell: SPELL });
    for (let look = 0; look < 4; look += 1) await poll();
    expect(window.progress).toHaveLength(1);
  });

  it('shows nothing while the studio does not answer', async () => {
    const { api, window, poll } = world();
    api.statusAnswer = statusOf({ running: JOB, spell: SPELL });
    await poll();
    api.statusAnswer = undefined;
    await poll();
    expect(window.progress.at(-1)).toBe('none');
  });

  it('stops looking when stopped', async () => {
    const { api, window, poll, stop } = world();
    stop();
    api.statusAnswer = statusOf({ running: JOB, spell: SPELL });
    await poll();
    expect(window.progress).toEqual([]);
  });
});
