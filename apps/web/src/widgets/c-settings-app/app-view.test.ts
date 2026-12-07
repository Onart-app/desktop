import { PRODUCT_NAME } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { projectCount } from '../../entities/gallery-move/index.ts';
import { w } from '../../shared/i18n/index.ts';
import {
  checkStep,
  openLabel,
  dataNote,
  phaseOfFailure,
  phaseOfVerdict,
  refusalLine,
} from './app-view.ts';

import type { DataFolderRefusalReason, DataFolderVerdict } from '@onart/contracts';

const refused = (
  reason: DataFolderRefusalReason,
  what?: 'models' | 'engine' | 'gallery' | 'data',
): DataFolderVerdict => ({
  ok: false,
  kind: 'refused',
  path: 'Z:\\x',
  reason,
  message: 'english',
  ...(what === undefined ? {} : { what }),
});

describe('the wording of a refused data folder', () => {
  it('says every reason of the judge in Ukrainian, never the English line', () => {
    const folder = w().web.widgets.cSettingsApp.dataFolder;
    const plain = w().web.entities.settings.path.plain;
    const words = (
      [
        ['same', folder.same],
        ['not-writable', folder.notWritable],
        ['in-use', folder.inUse],
        ['database-newer', folder.databaseNewer(PRODUCT_NAME)],
        ['unreadable', folder.unreadable],
        ['foreign', folder.foreign],
        ['anonymous', folder.anonymous],
        ['not-local', plain['not-local']],
        ['drive-root', plain['drive-root']],
      ] as const
    ).map(([reason, line]) => [refusalLine(reason, undefined, 'Z:\\x'), line]);
    for (const [got, want] of words) {
      expect(got).toBe(want);
    }
  });

  it('names the drive the user typed and what the folder lies in or would hold', () => {
    const path = w().web.entities.settings.path;
    expect(refusalLine('system-drive', undefined, 'c:\\data')).toBe(path.systemDrive('C'));
    expect(refusalLine('no-drive', undefined, 'Q:\\data')).toBe(path.noDrive('Q'));
    expect(refusalLine('inside', 'models', 'E:\\m\\x')).toBe(path.inside.models);
    expect(refusalLine('holds', 'gallery', 'E:\\')).toBe(path.holds.gallery);
    expect(refusalLine('inside', undefined, 'E:\\m\\x')).toBe(
      w().web.widgets.cSettingsApp.dataFolder.notFit,
    );
  });

  it('turns a verdict into the next phase', () => {
    expect(phaseOfVerdict(refused('foreign'), 'Z:\\x')).toEqual({
      kind: 'refused',
      text: w().web.widgets.cSettingsApp.dataFolder.foreign,
    });
    expect(phaseOfVerdict({ ok: true, kind: 'empty', path: 'F:\\New' }, 'f:/new')).toEqual({
      kind: 'confirm',
      path: 'F:\\New',
      contents: { kind: 'empty' },
    });
    expect(
      phaseOfVerdict(
        { ok: true, kind: 'onart', path: 'F:\\Old', projects: 3, frames: 40 },
        'F:\\Old',
      ),
    ).toMatchObject({ kind: 'confirm', contents: { kind: 'onart', projects: 3 } });
  });
});

describe("the shell's refusals", () => {
  it('words busy, unavailable and a refusal of the second judge', () => {
    const folder = w().web.widgets.cSettingsApp.dataFolder;
    expect(phaseOfFailure({ ok: false, reason: 'busy' }, 'F:\\x')).toEqual({
      kind: 'failed',
      text: folder.busy,
    });
    expect(phaseOfFailure({ ok: false, reason: 'unavailable' }, 'F:\\x')).toEqual({
      kind: 'failed',
      text: folder.setAtStart,
    });
    expect(phaseOfFailure({ ok: false, reason: 'refused', why: 'in-use' }, 'F:\\x')).toEqual({
      kind: 'failed',
      text: folder.inUse,
    });
    for (const reason of ['failed', 'forbidden', 'invalid'] as const) {
      expect(phaseOfFailure({ ok: false, reason }, 'F:\\x')).toEqual({
        kind: 'failed',
        text: folder.notChanged,
      });
    }
  });
});

describe('the note under the row', () => {
  it('is an empty line at rest and the start-time fact when no pointer decides', () => {
    expect(dataNote(true, { kind: 'idle' })).toEqual({ kind: 'empty' });
    expect(dataNote(false, { kind: 'idle' })).toEqual({
      kind: 'facts',
      parts: [w().web.shared.lib.lanWords.pinned],
    });
  });

  it('shows one state at a time', () => {
    const folder = w().web.widgets.cSettingsApp.dataFolder;
    expect(dataNote(true, { kind: 'checking' })).toEqual({ kind: 'status', text: folder.checking });
    expect(dataNote(true, { kind: 'applying' })).toEqual({ kind: 'status', text: folder.opening });
    expect(dataNote(true, { kind: 'refused', text: 'Root' })).toEqual({
      kind: 'refusal',
      text: 'Root',
    });
    expect(
      dataNote(true, {
        kind: 'confirm',
        path: 'F:\\Old',
        contents: { kind: 'onart', projects: 1 },
      }),
    ).toEqual({
      kind: 'confirm',
      open: folder.openWith(projectCount(1)),
      busy: false,
    });
    expect(
      dataNote(true, { kind: 'confirm', path: 'F:\\Old', contents: { kind: 'empty' } }, true),
    ).toMatchObject({ open: folder.openEmpty, busy: true });
  });

  it('says what the folder holds', () => {
    const folder = w().web.widgets.cSettingsApp.dataFolder;
    expect(openLabel({ kind: 'empty' })).toBe(folder.openEmpty);
    expect(openLabel({ kind: 'onart', projects: 0 })).toBe(folder.open);
    expect(openLabel({ kind: 'onart', projects: 3 })).toBe(folder.openWith(projectCount(3)));
    expect(openLabel({ kind: 'onart', projects: 12 })).toBe(folder.openWith(projectCount(12)));
  });
});

describe('checkStep', () => {
  const row = { changeable: true, busy: false, path: 'E:\\Data' };
  const idle = { kind: 'idle' } as const;

  it('asks the server about a new folder', () => {
    expect(checkStep(row, 'F:\\Work', idle)).toBe('ask');
  });

  it('skips a folder that cannot change and a call in flight', () => {
    expect(checkStep({ ...row, changeable: false }, 'F:\\Work', idle)).toBe('skip');
    expect(checkStep({ ...row, busy: true }, 'F:\\Work', idle)).toBe('skip');
  });

  it('takes an empty text or the folder in use back to the folder in use', () => {
    expect(checkStep(row, '', idle)).toBe('revert');
    expect(checkStep(row, 'e:/data/', idle)).toBe('revert');
  });

  it('does not judge the text the confirm already waits on twice', () => {
    const waiting = {
      kind: 'confirm',
      path: 'F:\\Work',
      contents: { kind: 'empty' },
    } as const;
    expect(checkStep(row, 'f:/work', waiting)).toBe('skip');
    expect(checkStep(row, 'F:\\Other', waiting)).toBe('ask');
  });
});
