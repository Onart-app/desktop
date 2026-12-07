import { describe, expect, it } from 'vitest';

import { hasNewerVersion, isInstalling, updateView } from './update-view.ts';

import type { UpdateAct, UpdateStatus } from '@onart/contracts';

const NEWER = {
  version: '0.2.0',
  notes: 'Notes',
  publishedAt: null,
  installer: { name: 'Onart-Setup-0.2.0.exe', url: 'u', bytes: 1 },
  hash: { name: 'Onart-Setup-0.2.0.exe.sha256', url: 'u', bytes: 1 },
};
const status = (change: Partial<UpdateStatus>): UpdateStatus => ({
  running: '0.1.0',
  repo: 'owner/name',
  checking: false,
  checkedAt: '2026-12-01T10:00:00.000Z',
  available: null,
  problem: null,
  act: { state: 'idle' },
  ...change,
});

describe('updateView', () => {
  it('reads the state a check left: latest, newer, never checked', () => {
    expect(updateView(status({})).kind).toBe('current');
    expect(updateView(status({ available: NEWER })).kind).toBe('available');
    expect(updateView(status({ checkedAt: null })).kind).toBe('unchecked');
  });

  it('keeps the last good check’s time and the newer version it knew while the feed is unreachable', () => {
    const view = updateView(status({ available: NEWER, problem: 'offline' }));
    expect(view.kind).toBe('offline');
    expect(view.checkedAt).toBe(Date.parse('2026-12-01T10:00:00.000Z'));
    expect(view.available?.version).toBe('0.2.0');
  });

  it('says not found when the repository or its release is not there', () => {
    expect(updateView(status({ checkedAt: null, problem: 'not-found' })).kind).toBe('not-found');
  });
});

describe('updateView and the act', () => {
  it('opens «Оновити» only while a newer version stands and nothing is at work, and «Скасувати» only before the studio is stopped', () => {
    const open = updateView(status({ available: NEWER }));
    expect([open.canApply, open.canCancel]).toEqual([true, false]);
    expect(updateView(status({})).canApply).toBe(false);
    expect(updateView(status({ available: NEWER, checking: true })).canApply).toBe(false);

    const working: UpdateAct[] = [
      { state: 'waiting', holds: [] },
      { state: 'verifying' },
      { state: 'keeping', received: 1, total: 4 },
      { state: 'copying' },
    ];
    for (const act of working) {
      const at = updateView(status({ available: NEWER, act }));
      expect([at.canApply, at.canCancel]).toEqual([false, true]);
    }
    const stopping = updateView(
      status({ available: NEWER, act: { state: 'stopping', installer: 'Onart-Setup-0.2.0.exe' } }),
    );
    expect([stopping.canApply, stopping.canCancel]).toEqual([false, false]);

    const failed = updateView(
      status({
        available: NEWER,
        act: { state: 'failed', stage: 'verifying', reason: 'hash-differs' },
      }),
    );
    expect([failed.canApply, failed.canCancel]).toEqual([true, false]);
  });

  it('says an update is under way from the wait to the hand-over, and not before, after a failure or while the status is cold', () => {
    const under = (act: UpdateAct) => isInstalling(status({ available: NEWER, act }));
    expect(under({ state: 'waiting', holds: [] })).toBe(true);
    expect(under({ state: 'downloading', received: 1, total: 4 })).toBe(true);
    expect(under({ state: 'stopping', installer: 'Onart-Setup-0.2.0.exe' })).toBe(true);
    expect(under({ state: 'idle' })).toBe(false);
    expect(under({ state: 'failed', stage: 'verifying', reason: 'hash-differs' })).toBe(false);
    expect(isInstalling(undefined)).toBe(false);
  });

  it('reads the download in whole percent, and none outside the download', () => {
    const downloading = (received: number, total: number) =>
      updateView(status({ available: NEWER, act: { state: 'downloading', received, total } }))
        .percent;
    expect(downloading(512, 1024)).toBe(50);
    expect(downloading(1024, 1024)).toBe(100);
    expect(downloading(10, 0)).toBe(0);
    const kept = updateView(
      status({ available: NEWER, act: { state: 'keeping', received: 1, total: 4 } }),
    );
    expect(kept.percent).toBe(25);
    expect(updateView(status({ available: NEWER })).percent).toBeNull();
  });
});

describe('hasNewerVersion', () => {
  it('lights the dot only while a newer version stands', () => {
    expect(hasNewerVersion(status({ available: NEWER }))).toBe(true);
    expect(hasNewerVersion(status({ problem: 'offline' }))).toBe(false);
    expect(hasNewerVersion(undefined)).toBe(false);
  });
});
