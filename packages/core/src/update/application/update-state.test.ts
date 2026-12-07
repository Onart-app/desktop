import { describe, expect, it } from 'vitest';

import { makeFixedClock, makeManualTimers } from '../../system/testing/index.ts';
import { makeFakeFeedRelease, makeFakeReleaseFeed } from '../testing/index.ts';
import { UPDATE_CHECK_EVERY_MS, makeUpdateState } from './update-state.ts';

import type { UpdateStatus } from '@onart/contracts';

const build = (feed: ReturnType<typeof makeFakeReleaseFeed>) => {
  const told: UpdateStatus[] = [];
  const timers = makeManualTimers();
  const state = makeUpdateState({
    feed,
    running: '0.1.0',
    repo: () => 'owner/name',
    clock: makeFixedClock('2026-12-01T10:00:00.000Z'),
    timers,
    changed: (status) => told.push(status),
  });
  return { state, told, timers };
};

describe('makeUpdateState', () => {
  it('holds a newer release that carries both files, with its notes', async () => {
    const release = makeFakeFeedRelease('v0.2.0');
    const { state } = build(makeFakeReleaseFeed({ kind: 'release', release }));
    const status = await state.check();
    expect(status.available?.version).toBe('0.2.0');
    expect(status.available?.notes).toBe(release.notes);
    expect(status.problem).toBeNull();
  });

  it('stays up to date when the release lacks its sha256 file, or is not newer, or is a pre-release of a release build', async () => {
    const whole = makeFakeFeedRelease('v0.2.0');
    const cases = [
      makeFakeFeedRelease('v0.2.0', { assets: whole.assets.slice(0, 1) }),
      makeFakeFeedRelease('v0.1.0'),
      makeFakeFeedRelease('v0.3.0-beta.1', { prerelease: true }),
    ];
    for (const release of cases) {
      const { state } = build(makeFakeReleaseFeed({ kind: 'release', release }));
      const status = await state.check();
      expect(status.available).toBeNull();
      expect(status.checkedAt).not.toBeNull();
      expect(status.problem).toBeNull();
    }
  });

  it('keeps the last good answer and its time while the feed is unreachable', async () => {
    const feed = makeFakeReleaseFeed({ kind: 'release', release: makeFakeFeedRelease('v0.2.0') });
    const { state } = build(feed);
    const good = await state.check();
    feed.answer({ kind: 'unreachable' });
    const offline = await state.check();
    expect(offline.problem).toBe('offline');
    expect(offline.checkedAt).toBe(good.checkedAt);
    expect(offline.available).toEqual(good.available);
  });

  it('says not found, and forgets the release it knew, when the repository or its release is not there', async () => {
    const feed = makeFakeReleaseFeed({ kind: 'release', release: makeFakeFeedRelease('v0.2.0') });
    const { state } = build(feed);
    await state.check();
    feed.answer({ kind: 'not-found' });
    const gone = await state.check();
    expect(gone.problem).toBe('not-found');
    expect(gone.available).toBeNull();
  });

  it('checks at start and again a day after each check, until it stops', async () => {
    const feed = makeFakeReleaseFeed({ kind: 'release', release: makeFakeFeedRelease('v0.2.0') });
    const { state, timers } = build(feed);
    state.start();
    await state.check();
    expect(feed.asked).toHaveLength(1);
    timers.advance(UPDATE_CHECK_EVERY_MS);
    await state.check();
    expect(feed.asked).toHaveLength(2);
    await state.stop();
    expect(timers.pending()).toBe(0);
  });

  it('drops what it knew when the repository changes and asks the new source', async () => {
    const feed = makeFakeReleaseFeed({ kind: 'release', release: makeFakeFeedRelease('v0.2.0') });
    const { state } = build(feed);
    await state.check();
    feed.answer({ kind: 'not-found' });
    state.sourceChanged();
    expect(state.status().available).toBeNull();
    expect((await state.check()).problem).toBe('not-found');
  });
});
