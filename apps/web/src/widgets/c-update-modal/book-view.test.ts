import { describe, expect, it } from 'vitest';

import { f, w } from '../../shared/i18n/index.ts';
import { actLine } from './act-line.ts';
import { bookView } from './book-view.ts';
import { updateView } from '../../entities/update/index.ts';

import type { UpdateAct, UpdateStatus } from '@onart/contracts';

const RELEASE = {
  version: '0.9.0',
  notes: 'Notes',
  publishedAt: '2026-12-08T12:00:00Z',
};

const status = (act: UpdateAct): UpdateStatus => ({
  running: act.state === 'updated' ? '0.9.0' : '0.8.5',
  repo: 'owner/name',
  checking: false,
  checkedAt: '2026-12-09T08:00:00Z',
  available:
    act.state === 'updated'
      ? null
      : {
          ...RELEASE,
          installer: { name: 'Setup.exe', url: 'u', bytes: 1 },
          hash: { name: 'Setup.exe.sha256', url: 'u', bytes: 1 },
        },
  problem: null,
  act,
});

const words = () => w().web.widgets.cUpdateModal.act;
const lineOf = (act: UpdateAct, queued = 3) => actLine(updateView(status(act)), '0.8.5', queued);

describe('actLine', () => {
  it('says one true step of the act, with the percent only where the act reports one', () => {
    expect(lineOf({ state: 'idle' })).toBeNull();
    expect(lineOf({ state: 'waiting', holds: [] })?.text).toBe(words().preparing);
    expect(
      lineOf({
        state: 'waiting',
        holds: [
          { kind: 'job', job: null },
          { kind: 'queue', job: null },
        ],
      })?.text,
    ).toBe(words().waiting(w().web.widgets.cSettingsUpdate.holds.frames(3)));
    expect(lineOf({ state: 'downloading', received: 25, total: 100 })).toEqual({
      text: words().downloading,
      value: 0.25,
      percent: f().percent(25),
    });
    expect(lineOf({ state: 'verifying' })).toEqual({
      text: words().verifying,
      value: null,
      percent: null,
    });
    expect(lineOf({ state: 'keeping', received: 50, total: 100 })).toEqual({
      text: words().keeping('0.8.5'),
      value: 0.5,
      percent: f().percent(50),
    });
    expect(lineOf({ state: 'copying' })?.text).toBe(words().copying);
    expect(lineOf({ state: 'stopping', installer: 'Setup.exe' })?.text).toBe(words().stopping);
  });
});

describe('bookView', () => {
  it('offers the update with «Оновити» on the PC and the facts alone on another device', () => {
    const pc = bookView(status({ state: 'idle' }), RELEASE, true, 0);
    expect(pc.foot).toEqual({ kind: 'offer', install: true, enabled: true });
    expect(pc.title).toBe(w().web.widgets.cUpdateModal.title);
    expect(pc.facts[0]).toBe(w().web.widgets.cSettingsUpdate.version('0.9.0'));
    expect(pc.facts).toHaveLength(2);
    expect(bookView(status({ state: 'idle' }), RELEASE, false, 0).foot).toMatchObject({
      kind: 'offer',
      install: false,
    });
  });

  it('shows the act in the buttons’ place, with «Скасувати» only on the PC and only before the studio stops', () => {
    const running: UpdateAct[] = [
      { state: 'waiting', holds: [{ kind: 'helper', job: null }] },
      { state: 'downloading', received: 1, total: 2 },
      { state: 'verifying' },
      { state: 'keeping', received: 1, total: 2 },
      { state: 'copying' },
    ];
    for (const act of running) {
      expect(bookView(status(act), RELEASE, true, 0).foot).toMatchObject({
        kind: 'act',
        cancel: true,
      });
      expect(bookView(status(act), RELEASE, false, 0).foot).toMatchObject({
        kind: 'act',
        cancel: false,
      });
    }
    const stopping = status({ state: 'stopping', installer: 'Setup.exe' });
    expect(bookView(stopping, RELEASE, true, 0).foot).toMatchObject({ kind: 'act', cancel: false });
  });

  it('says why a failed act stopped and offers «Спробувати знову» on the PC', () => {
    const failed = status({ state: 'failed', stage: 'downloading', reason: 'no-room' });
    const text = w().web.widgets.cSettingsUpdate;
    expect(bookView(failed, RELEASE, true, 0).foot).toEqual({
      kind: 'failed',
      reason: text.act.failed(text.failures['no-room']),
      retry: true,
    });
    expect(bookView(failed, RELEASE, false, 0).foot).toMatchObject({
      kind: 'failed',
      retry: false,
    });
  });

  it('says «Оновлено до …» with «Готово» once the new version runs', () => {
    const done = bookView(
      status({ state: 'updated', from: '0.8.5', to: '0.9.0' }),
      RELEASE,
      false,
      0,
    );
    expect(done.title).toBe(w().web.widgets.cSettingsUpdate.act.updated('0.9.0'));
    expect(done.foot).toEqual({ kind: 'done' });
  });
});
