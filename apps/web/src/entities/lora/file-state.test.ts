import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { HUB_DOWNLOAD_REFUSALS } from '../../shared/lib/index.ts';
import { refusalOf, detailGap } from './failures.ts';
import { detailFiles, fileSlot, repoSlot, rowSize } from './file-state.ts';

import type { HubFile, HubRepo } from '@onart/contracts';

const file = (over: Partial<HubFile> = {}): HubFile => ({
  path: 'lora.safetensors',
  bytes: 295 * 1024 ** 2,
  sha256: 'b'.repeat(64),
  compatibility: 'compatible',
  state: { state: 'missing' },
  ...over,
});
const repo = (files: HubFile[] | undefined, over: Partial<HubRepo> = {}): HubRepo => ({
  repo: 'acme/x',
  author: 'acme',
  name: 'x',
  provider: 'huggingface',
  likes: 0,
  downloads: 0,
  kind: 'image',
  nsfw: false,
  fileCount: files?.length ?? 1,
  installed: false,
  ...(files === undefined ? {} : { files }),
  ...over,
});
const here = { failures: {}, phone: false };
const QUEUED = () => w().web.shared.lib.hubSlot.queued;
const refusals = () => w().web.shared.lib.hubWords.refusals;

describe('fileSlot', () => {
  it('keeps the download icon on a file that does not fit: the verdict is a guess', () => {
    expect(fileSlot('acme/x', file({ compatibility: 'incompatible' }), here).action).toBe(
      'download',
    );
    expect(fileSlot('acme/x', file({ compatibility: 'unknown' }), here).action).toBe('download');
    expect(fileSlot('acme/x', file({ compatibility: 'unchecked' }), here).action).toBe('download');
  });
});

describe('repoSlot and rowSize', () => {
  it('acts on the one file of a single-file repo and shows its size', () => {
    const one = repo([file()]);
    expect(repoSlot(one, here).action).toBe('download');
    expect(rowSize(one)).toBe('295MB');
  });

  it('has no button for a repo of several files, but shows the check and the words of a download', () => {
    const many = repo([file(), file({ path: 'b.safetensors' })]);
    expect(repoSlot(many, here)).toMatchObject({ action: null, word: null });
    expect(rowSize(many)).toBe('');
    const moving = repo([
      file(),
      file({ path: 'b', state: { state: 'downloading', received: 1, total: 2, percent: 7 } }),
    ]);
    expect(repoSlot(moving, here)).toMatchObject({ action: null, word: '7%' });
    expect(repoSlot({ ...many, installed: true }, here).action).toBe('installed');
  });

  it('says the studio’s count of a download for a repo whose files are not listed', () => {
    const unread = repo(undefined, { download: { received: 5, total: 10, percent: 50 } });
    expect(repoSlot(unread, here)).toMatchObject({ word: '50%', running: true });
    expect(
      repoSlot(repo(undefined, { download: { received: 0, total: 10, percent: 0 } }), here).word,
    ).toBe(QUEUED());
  });

  it('draws nothing for a repo whose files are not read yet, and the check once something is installed', () => {
    const unread = repo(undefined);
    expect(repoSlot(unread, here).action).toBeNull();
    expect(rowSize(unread)).toBe('');
    expect(repoSlot({ ...unread, installed: true }, here).action).toBe('installed');
  });
});

describe('detailFiles', () => {
  it('words a file that does not fit or was not checked, and hints in Ukrainian on hover (the studio’s English reason is never shown)', () => {
    const rows = detailFiles(
      'acme/x',
      [
        file({ path: 'a' }),
        file({ path: 'b', compatibility: 'incompatible', reason: 'другий базовий' }),
        file({ path: 'c', compatibility: 'unknown', reason: 'невідомий заголовок' }),
        file({ path: 'd', compatibility: 'unchecked' }),
        file({ path: 'e', compatibility: 'unknown', state: { state: 'present', name: 'n' } }),
      ],
      here,
    );
    expect(rows.map((row) => row.word)).toEqual([
      null,
      w().web.entities.lora.fileState.incompatibleWord,
      w().web.entities.lora.fileState.uncheckedWord,
      w().web.entities.lora.fileState.uncheckedWord,
      null,
    ]);
    expect(rows.map((row) => row.title)).toEqual([
      undefined,
      w().web.entities.lora.fileState.incompatible,
      w().web.entities.lora.fileState.unknown,
      undefined,
      undefined,
    ]);
    expect(rows[1]?.slot.action).toBe('download');
    expect(rows[0]?.size).toBe('295MB');
  });

  it('puts the word of a download in place of the note', () => {
    const [row] = detailFiles(
      'acme/x',
      [file({ compatibility: 'unknown', state: { state: 'queued' } })],
      here,
    );
    expect(row?.word).toBe(QUEUED());
  });
});

describe('refusalOf and detailGap', () => {
  const conflict = (reason: string) => ({ code: 'CONFLICT', data: { reason } });

  it('words every refusal of the shared download table, and its own codes, as one fact', () => {
    const { lora } = w().web.entities;
    for (const [reason, line] of Object.entries(HUB_DOWNLOAD_REFUSALS)) {
      expect(refusalOf(conflict(reason))).toBe(line);
    }
    expect(refusalOf({ code: 'UNSUPPORTED_BY_MODEL' })).toBe(lora.refusals.unsupported);
    expect(refusalOf({ code: 'NOT_FOUND' })).toBe(lora.refusals.notFound);
  });

  it('never shows the studio’s English, and survives any shape of error', () => {
    const silent = w().common.backendSilent;
    expect(refusalOf(new Error('boom'))).toBe(silent);
    expect(refusalOf(null)).toBe(silent);
    expect(refusalOf({ code: 'CONFLICT', data: { reason: 'something-new' } })).toBe(silent);
    expect(refusalOf({ code: 'CONFLICT', message: 'boom' })).toBe(silent);
    // a reason that is an inherited key is not a reason
    expect(refusalOf(conflict('constructor'))).toBe(silent);
  });

  it('says what an empty detail lacks', () => {
    expect(detailGap(conflict('offline'))).toEqual({ text: refusals().offline, network: true });
    expect(detailGap(conflict('rate-limited'))).toEqual({
      text: refusals()['rate-limited'],
      network: true,
    });
    expect(detailGap({ code: 'NOT_FOUND' })).toEqual({
      text: w().web.entities.lora.refusals.noDetail,
      network: false,
    });
  });
});
