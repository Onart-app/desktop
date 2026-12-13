import { describe, expect, it } from 'vitest';

import { makeManualTimers } from '../../system/testing/index.ts';
import { makeFakeFeedRelease, makeFakeUpdatePorts } from '../testing/index.ts';
import { newerRelease } from '../domain/newer-release.ts';
import {
  UPDATE_HAND_OVER_PATIENCE_MS,
  UPDATE_WAIT_RECHECK_MS,
  makeUpdateAct,
} from './update-act.ts';

import type { FeedAnswer } from './ports.ts';
import type { JobId } from '@onart/contracts';

const JOB = 'job_0123456789' as JobId;

const build = () => {
  const ports = makeFakeUpdatePorts();
  const timers = makeManualTimers();
  const release = newerRelease('0.1.0', makeFakeFeedRelease('v0.2.0'));
  /** The state's name at each change the act told. */
  const states: string[] = [];
  const act = makeUpdateAct({
    release: () => release ?? null,
    ...ports,
    timers,
    changed: () => states.push(act.state().state),
  });
  /** Lets the act's awaited ports settle. */
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  };
  return { act, ports, timers, settle, states };
};

describe('the installing act', () => {
  it('waits while a job runs, names it, cuts nothing, and goes on when the studio is quiet', async () => {
    const { act, ports, timers, settle } = build();
    ports.holds = [{ kind: 'job', job: JOB }];

    await act.apply();
    await settle();
    expect(act.state()).toEqual({ state: 'waiting', holds: [{ kind: 'job', job: JOB }] });
    expect(ports.calls).toEqual([]);

    ports.holds = [];
    timers.advance(UPDATE_WAIT_RECHECK_MS);
    await settle();

    expect(ports.calls).toEqual(['download:0.2.0', 'verify:0.2.0', 'copy:0.1.0', 'handed:0.2.0']);
    expect(act.state()).toEqual({ state: 'stopping', installer: 'Onart-Setup-0.2.0.exe' });
  });

  it('stops before any copy when the hash differs, and says where and why', async () => {
    const { act, ports, settle } = build();
    ports.failing = { step: 'verify', reason: 'hash-differs' };

    await act.apply();
    await settle();

    expect(act.state()).toEqual({ state: 'failed', stage: 'verifying', reason: 'hash-differs' });
    expect(ports.calls).toEqual(['download:0.2.0', 'verify:0.2.0']);
  });

  it('fetches the running version’s own installer from its release and keeps it as the way back when none is kept', async () => {
    const { act, ports, settle, states } = build();
    ports.feed.answerTag('v0.1.0', { kind: 'release', release: makeFakeFeedRelease('v0.1.0') });

    await act.apply();
    await settle();

    expect(ports.calls).toEqual([
      'download:0.2.0',
      'verify:0.2.0',
      'download:0.1.0',
      'verify:0.1.0',
      'copy:0.1.0',
      'handed:0.2.0+Onart-Setup-0.1.0.exe',
    ]);
    expect(states).toContain('keeping');
    expect(ports.feed.asked).toEqual([{ repo: 'owner/name', tag: 'v0.1.0' }]);
  });

  it('asks nothing of the feed when the installer of the running version is already kept', async () => {
    const { act, ports, settle } = build();
    ports.kept = 'Onart-Setup-0.1.0.exe';

    await act.apply();
    await settle();

    expect(ports.feed.asked).toEqual([]);
    expect(ports.calls.at(-1)).toBe('handed:0.2.0+Onart-Setup-0.1.0.exe');
  });

  it('goes on with no way back when the running version has no release, or its installer cannot be fetched', async () => {
    const missing = build();
    await missing.act.apply();
    await missing.settle();
    expect(missing.ports.calls).toEqual([
      'download:0.2.0',
      'verify:0.2.0',
      'copy:0.1.0',
      'handed:0.2.0',
    ]);
    expect(missing.act.state().state).toBe('stopping');

    const cut = build();
    cut.ports.feed.answerTag('v0.1.0', { kind: 'release', release: makeFakeFeedRelease('v0.1.0') });
    cut.ports.previousFails = true;
    await cut.act.apply();
    await cut.settle();
    expect(cut.ports.calls.at(-1)).toBe('handed:0.2.0');
    expect(cut.act.state().state).toBe('stopping');
  });

  it('copies again once the studio is quiet when work arrived while the copy was taken', async () => {
    const { act, ports, timers, settle } = build();
    ports.onCopy = () => {
      ports.holds = [{ kind: 'queue', job: null }];
    };

    await act.apply();
    await settle();
    expect(act.state().state).toBe('waiting');

    ports.holds = [];
    timers.advance(UPDATE_WAIT_RECHECK_MS);
    await settle();

    expect(ports.calls.filter((call) => call.startsWith('copy'))).toHaveLength(2);
    expect(act.state().state).toBe('stopping');
  });

  it('ends the wait on a cancel, changes nothing, and may begin again', async () => {
    const { act, ports, settle } = build();
    ports.holds = [{ kind: 'download', job: null }];

    await act.apply();
    await settle();
    expect(act.cancel()).toEqual({ state: 'idle' });
    await act.stop();

    expect(ports.calls).toEqual([]);
    ports.holds = [];
    await expect(act.apply()).resolves.toMatchObject({ state: 'waiting' });
    await act.stop();
  });

  it('keeps a cancelled run out of the state and out of the next run once its last question answers', async () => {
    const { act, ports, settle } = build();
    const answers: ((answer: FeedAnswer) => void)[] = [];
    ports.feed.byTag = () =>
      new Promise((resolve) => {
        answers.push(resolve);
      });

    await act.apply();
    await settle();
    expect(act.state().state).toBe('verifying');
    act.cancel();
    await act.apply();
    await settle();
    answers[0]?.({ kind: 'release', release: makeFakeFeedRelease('v0.1.0') });
    await settle();

    expect(act.state().state).toBe('verifying');
    await expect(act.apply()).rejects.toMatchObject({ code: 'CONFLICT' });
    answers[1]?.({ kind: 'not-found' });
    await act.stop();
  });

  it('takes no cancel once the record for the installer is being written, so a cancelled act never reaches the installer', async () => {
    const { ports, settle } = build();
    let written: (() => void) | undefined;
    const act = makeUpdateAct({
      release: () => newerRelease('0.1.0', makeFakeFeedRelease('v0.2.0')) ?? null,
      ...ports,
      record: {
        ...ports.record,
        handed: () =>
          new Promise((resolve) => {
            written = resolve;
          }),
      },
      timers: makeManualTimers(),
      changed: () => undefined,
    });

    await act.apply();
    await settle();
    expect(act.cancel().state).toBe('copying');
    written?.();
    await settle();

    expect(act.state()).toEqual({ state: 'stopping', installer: 'Onart-Setup-0.2.0.exe' });
    await act.stop();
  });

  it('refuses a second act while one runs and an act with no newer release', async () => {
    const { act, ports } = build();
    ports.holds = [{ kind: 'engine', job: null }];
    await act.apply();
    await expect(act.apply()).rejects.toMatchObject({ code: 'CONFLICT' });
    await act.stop();

    const none = makeUpdateAct({
      release: () => null,
      ...ports,
      timers: makeManualTimers(),
      changed: () => undefined,
    });
    await expect(none.apply()).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('says so and withdraws the record when no app window stops the studio after the hand-over', async () => {
    const { act, ports, timers, settle } = build();

    await act.apply();
    await settle();
    timers.advance(UPDATE_HAND_OVER_PATIENCE_MS);
    await settle();

    expect(act.state()).toEqual({ state: 'failed', stage: 'stopping', reason: 'no-shell' });
    expect(ports.calls.at(-1)).toBe('withdrawn');
  });

  it('is never undercut by a shell that has begun its stop: a claimed record is kept and the act waits on for the process’s exit', async () => {
    const { act, ports, timers, settle } = build();

    await act.apply();
    await settle();
    ports.claimed = true; // the app window claims the record just as the patience runs out
    timers.advance(UPDATE_HAND_OVER_PATIENCE_MS);
    await settle();

    expect(ports.calls.at(-1)).toBe('withdraw-refused');
    expect(act.state()).toEqual({ state: 'stopping', installer: 'Onart-Setup-0.2.0.exe' });

    timers.advance(UPDATE_HAND_OVER_PATIENCE_MS);
    await settle();
    expect(act.state().state).toBe('stopping');

    await act.stop(); // the process's exit for the installer ends the act
    expect(ports.calls).not.toContain('withdrawn');
  });

  it('keeps the record when the studio is stopped for the installer, which is the hand-over itself', async () => {
    const { act, ports, settle } = build();

    await act.apply();
    await settle();
    await act.stop();

    expect(ports.calls).not.toContain('withdrawn');
  });

  describe('after an update, the engine the new version pins', () => {
    const afterUpdate = (started: { from: string; to: string } | undefined) => {
      const ports = makeFakeUpdatePorts();
      const act = makeUpdateAct({
        release: () => newerRelease('0.1.0', makeFakeFeedRelease('v0.2.0')) ?? null,
        ...ports,
        timers: makeManualTimers(),
        changed: () => undefined,
        started,
      });
      return { act, ports };
    };

    it('is the act’s last step: it reads engine while the engine is built and updated again at its end', () => {
      const { act } = afterUpdate({ from: '0.1.0', to: '0.2.0' });

      act.engine({ index: 3, total: 9 });
      expect(act.state()).toEqual({ state: 'engine', to: '0.2.0', index: 3, total: 9 });

      act.engine(null);
      expect(act.state()).toEqual({ state: 'updated', from: '0.1.0', to: '0.2.0' });
    });

    it('is no step of a start that did not follow an update, nor of a run or a failure of the act', async () => {
      const plain = afterUpdate(undefined);
      plain.act.engine({ index: 1, total: 9 });
      expect(plain.act.state().state).toBe('idle');

      const { act, ports } = afterUpdate({ from: '0.1.0', to: '0.2.0' });
      ports.failing = { step: 'verify', reason: 'hash-differs' };
      await act.apply();
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
      expect(act.state().state).toBe('failed');

      act.engine({ index: 1, total: 9 });
      expect(act.state().state).toBe('failed');
    });
  });
});
