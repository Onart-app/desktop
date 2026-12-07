import { describe, expect, it } from 'vitest';

import { w } from '../i18n/index.ts';
import { installedStatus, splitHere, statusRow } from './hub-installed.ts';

import type { StatusRowInput } from './hub-installed.ts';

describe('installedStatus: the row under an installed model’s card', () => {
  it('says the size on disk of a model that is here, in the unit of the file rows', () => {
    expect(installedStatus(4_500_000_000, true)?.size).toBe('4,2GB');
    expect(installedStatus(309_000_000, true)?.size).toBe('295MB');
  });

  it('says a catalog model’s size in GB whatever its size, as its card and «Файли» do', () => {
    expect(installedStatus(1_900_000, true, 'model')?.size).toBe('0,1GB');
    expect(installedStatus(12_000_000_000, true, 'model')?.size).toBe('11,2GB');
  });

  it('is no row for a model that is not on this PC', () => {
    expect(installedStatus(null, true)).toBeNull();
  });

  it('offers «Відкрити теку» on the PC only', () => {
    expect(installedStatus(1_000_000_000, true)?.folder).toBe(true);
    expect(installedStatus(1_000_000_000, false)?.folder).toBe(false);
  });
});

const HERE = { size: '4,2GB', folder: true } as const;
const ABSENT = { size: '16,9GB', word: null, action: 'download', running: false } as const;
const input = (patch: Partial<StatusRowInput>): StatusRowInput => ({
  installed: null,
  fetch: ABSENT,
  removable: false,
  blocked: null,
  ...patch,
});

describe('statusRow: one row in every state', () => {
  it('not installed: «Не встановлено» with the size to fetch and «Встановити»; a failure, a model partly here and a phone change only what they must', () => {
    expect(statusRow(input({}))).toEqual({
      state: 'absent',
      lead: w().web.shared.lib.engineWords.notInstalled,
      size: '16,9GB',
      word: null,
      hint: undefined,
      folder: false,
      install: true,
      cancel: false,
      remove: false,
      blocked: null,
      refused: null,
      locked: false,
    });
    const failed = statusRow(
      input({ fetch: { ...ABSENT, word: 'failed', hint: 'No room on the disk' } }),
    );
    expect(failed).toMatchObject({ state: 'absent', word: 'failed', install: true });
    expect(failed.hint).toBe('No room on the disk');
    // own weights partly on disk: still not installed, and «Видалити» stays
    expect(statusRow(input({ removable: true }))).toMatchObject({ install: true, remove: true });
    // a phone's slot has no button
    expect(statusRow(input({ fetch: { ...ABSENT, action: null } }))).toMatchObject({
      state: 'absent',
      install: false,
    });
  });

  it('running: the progress and «Скасувати», no «Встановити», no «Видалити» even for a model partly here; a phone sees the progress without a button', () => {
    const row = statusRow(
      input({
        fetch: { size: '16,9GB', word: '42%', action: 'cancel', running: true },
        removable: true,
      }),
    );
    expect(row).toMatchObject({
      state: 'running',
      lead: w().web.shared.lib.hubInstalled.downloading,
      word: '42%',
    });
    expect(row).toMatchObject({ install: false, cancel: true, remove: false });
    // queued, on a phone, before any word: the slot owner says it runs
    expect(
      statusRow(input({ fetch: { size: '', word: null, action: null, running: true } })),
    ).toMatchObject({ state: 'running', cancel: false, install: false });
  });

  it('installed: the size on disk, «Відкрити теку» and «Видалити»; no «Встановити» even when the recommended quant is not here; a phone gets neither button', () => {
    const row = statusRow(
      input({
        installed: HERE,
        fetch: { size: '', word: null, action: 'installed', running: false },
        removable: true,
      }),
    );
    expect(row).toMatchObject({
      state: 'installed',
      lead: w().common.installed,
      size: '4,2GB',
      word: null,
      folder: true,
      install: false,
      cancel: false,
      remove: true,
    });
    expect(statusRow(input({ installed: HERE, removable: true })).install).toBe(false);
    expect(statusRow(input({ installed: { size: '4,2GB', folder: false } }))).toMatchObject({
      state: 'installed',
      folder: false,
      remove: false,
    });
  });

  it('blocked: «Видалити» stays with its reason', () => {
    const row = statusRow(input({ installed: HERE, removable: true, blocked: 'A job runs' }));
    expect(row).toMatchObject({ remove: true, blocked: 'A job runs' });
  });
});

describe('splitHere: the files of a model page that are here, and the rest', () => {
  const file = (path: string, action: 'installed' | 'download' | null) => ({ path, action });

  it('keeps the studio’s order on both sides and drops a group left empty on a side', () => {
    const groups = [
      { key: 'quants', files: [file('a', 'download'), file('b', 'installed'), file('c', null)] },
      { key: 'vision', files: [file('p', 'installed')] },
    ];
    const { here, rest } = splitHere(groups);
    expect(here.map((group) => [group.key, group.files.map((one) => one.path)])).toEqual([
      ['quants', ['b']],
      ['vision', ['p']],
    ]);
    expect(rest.map((group) => [group.key, group.files.map((one) => one.path)])).toEqual([
      ['quants', ['a', 'c']],
    ]);
  });
});
