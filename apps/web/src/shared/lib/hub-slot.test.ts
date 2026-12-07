import { describe, expect, it } from 'vitest';

import { w } from '../i18n/index.ts';
import {
  formatFileSize,
  HUB_DOWNLOAD_ENDS,
  hubFileSlot,
  hubFileStateOf,
  INSTALLED_SLOT,
  NO_SLOT,
} from './hub-slot.ts';
import { fileKey } from './hub-words.ts';

import type { HubFileState } from '@onart/contracts';

const MIB = 1024 ** 2;
const file = (state: HubFileState) => ({ path: 'a.gguf', bytes: 300 * MIB, state });
const ctx = { failures: {}, phone: false };

describe('formatFileSize', () => {
  it('says mebibytes under a gibibyte and gibibytes above', () => {
    expect(formatFileSize(300 * MIB)).toContain('MB');
    expect(formatFileSize(3 * 1024 * MIB)).toContain('GB');
  });
});

describe('hubFileSlot', () => {
  it('shows the white check for a file that is here', () => {
    expect(hubFileSlot('r', file({ state: 'present', name: 'a.gguf' }), false, ctx)).toEqual(
      INSTALLED_SLOT,
    );
  });

  it('locks the download of a file whose source needs a key that is not stored, saying which, and leaves a file that is here alone', () => {
    const missing = hubFileSlot('r', file({ state: 'missing' }), false, {
      ...ctx,
      needsKey: 'huggingface',
      keyLocked: true,
    });
    expect(missing).toMatchObject({
      action: 'download',
      locked: true,
      refused: w().web.shared.lib.hubWords.refusals.gated,
    });
    expect(hubFileSlot('r', file({ state: 'missing' }), false, ctx).locked).toBeUndefined();
    // a Civitai model with no key stored and no refusal: the row shows (needsKey) while the download stays open
    const open = hubFileSlot('civitai/5', file({ state: 'missing' }), false, {
      ...ctx,
      needsKey: 'civitai',
    });
    expect(open).toMatchObject({ action: 'download', refused: undefined });
    expect(open.locked).toBeUndefined();
    expect(
      hubFileSlot('r', file({ state: 'present', name: 'a.gguf' }), false, {
        ...ctx,
        needsKey: 'civitai',
      }),
    ).toEqual(INSTALLED_SLOT);
  });

  it('shows the percent and a cancel while downloading, the word and a cancel while queued', () => {
    expect(
      hubFileSlot(
        'r',
        file({ state: 'downloading', received: 126 * MIB, total: 300 * MIB, percent: 42 }),
        false,
        ctx,
      ),
    ).toMatchObject({
      word: '42%',
      action: 'cancel',
      label: w().common.stopDownload,
    });
    expect(hubFileSlot('r', file({ state: 'queued' }), false, ctx)).toMatchObject({
      word: w().web.shared.lib.hubSlot.queued,
      action: 'cancel',
    });
  });

  it('offers the download of a missing file with its size', () => {
    const slot = hubFileSlot('r', file({ state: 'missing' }), false, ctx);
    expect(slot.action).toBe('download');
    expect(slot.label.startsWith(`${w().common.download} (300`)).toBe(true);
    expect(slot.word).toBeNull();
  });

  it('says «не вдалося» with the reason on hover after a failure', () => {
    const failures = { [fileKey('r', 'a.gguf')]: { reason: 'low-disk' } };
    const slot = hubFileSlot('r', file({ state: 'missing' }), false, { failures, phone: false });
    expect(slot).toMatchObject({ word: w().web.shared.lib.hubSlot.failed, action: 'download' });
    expect(slot.title).toBe(w().web.shared.lib.hubWords.failure['low-disk']);
    expect(slot.label.startsWith(`${w().common.retry} (300`)).toBe(true);
  });

  it('has no icon for a hidden file and a phone gets the check alone', () => {
    expect(hubFileSlot('r', file({ state: 'missing' }), true, ctx)).toEqual(NO_SLOT);
    const phone = { failures: {}, phone: true };
    expect(hubFileSlot('r', file({ state: 'missing' }), false, phone)).toEqual(NO_SLOT);
    expect(hubFileSlot('r', file({ state: 'queued' }), false, phone)).toMatchObject({
      word: w().web.shared.lib.hubSlot.queued,
      action: null,
    });
    expect(hubFileSlot('r', file({ state: 'present', name: 'a.gguf' }), false, phone)).toEqual(
      INSTALLED_SLOT,
    );
  });

  it('gives a phone the buttons while its right «Моделі» is on, and the same buttons refused with the reason while it is off', () => {
    const open = { failures: {}, phone: true, door: { open: true, reason: undefined } };
    const shut = { failures: {}, phone: true, door: { open: false, reason: 'why' } };
    for (const [state, action] of [
      ['missing', 'download'],
      ['queued', 'cancel'],
    ] as const) {
      expect(hubFileSlot('r', file({ state }), false, open)).toMatchObject({
        action,
        refused: undefined,
      });
      expect(hubFileSlot('r', file({ state }), false, shut)).toMatchObject({
        action,
        refused: 'why',
      });
    }
  });
});

describe('a hub download event in the cache', () => {
  const progress = { received: 10, total: 40, percent: 25 };

  it('writes a queued and a running file as its state, and leaves an end to a refetch', () => {
    expect(hubFileStateOf({ state: 'queued', ...progress })).toEqual({ state: 'queued' });
    expect(hubFileStateOf({ state: 'downloading', ...progress })).toEqual({
      state: 'downloading',
      ...progress,
    });
    for (const state of ['downloaded', 'failed', 'cancelled'] as const) {
      expect(hubFileStateOf({ state, ...progress })).toBeNull();
      expect(HUB_DOWNLOAD_ENDS.has(state)).toBe(true);
    }
    expect(HUB_DOWNLOAD_ENDS.has('downloading')).toBe(false);
  });
});

describe('hubFileSlot after a refusal for want of a key', () => {
  it('shows the lock only, no failed word and no retry, once the studio locks the repo (the failure is the lock)', () => {
    const failures = { [fileKey('civitai/5', 'a.gguf')]: { reason: 'gated', message: 'raw' } };

    const locked = hubFileSlot('civitai/5', file({ state: 'missing' }), false, {
      failures,
      phone: false,
      needsKey: 'civitai',
      keyLocked: true,
    });
    const unlocked = hubFileSlot('civitai/5', file({ state: 'missing' }), false, {
      failures,
      phone: false,
    });

    expect(locked).toMatchObject({ word: null, locked: true, title: undefined });
    expect(unlocked.word).not.toBeNull();
  });
});
