import { describe, expect, it } from 'vitest';

import { en } from '../../packages/i18n/src/en/index.ts';
import { uk } from '../../packages/i18n/src/uk/index.ts';

import { macro } from './guards-macro.ts';
import { includeContent, nsisString } from './plan.ts';
import { stayedText } from './uninstall/offer.ts';

describe('the uninstaller’s last notice: the finish page words what went and what stayed', () => {
  const words = [
    'finishTitle',
    'done',
    'unlisted',
    'freed',
    'left',
    'sharedWhy',
    'leftOthers',
    'leftFailed',
    'notStopped',
    'progressTitle',
    'progressSubtitle',
  ] as const;

  it('takes its words from the installer words of both languages, whole, and says no sentence of its own in a script', () => {
    const include = includeContent(150, 70);
    for (const name of words) {
      for (const [lcid, tree] of [
        [1033, en.installer.uninstall],
        [1058, uk.installer.uninstall],
      ] as const) {
        const word = `onartUn${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`;
        expect(include).toContain(`LangString ${word} ${String(lcid)} "${nsisString(tree[name])}"`);
      }
      expect(uk.installer.uninstall[name]).not.toBe(en.installer.uninstall[name]);
    }
  });

  it('gives the uninstaller window its own caption in both languages, through the name NSIS reads it by', () => {
    const include = includeContent(150, 70);
    for (const [lcid, tree] of [
      [1033, en.installer.uninstall],
      [1058, uk.installer.uninstall],
    ] as const) {
      expect(include).toContain(`LangString ^UninstallCaption ${String(lcid)} "${tree.caption}"`);
    }
  });

  it('no longer says where the root stays in a box of its own: the finish page holds it, and nothing reads the pointer by PowerShell', () => {
    const remove = macro('customRemoveFiles');
    expect(remove.some((line) => line.startsWith('MessageBox '))).toBe(false);
    expect(remove.join('\n')).not.toMatch(/ONART_INSTALL_DIR|ONART_LINE_FILE|onart-data\.json/);
  });

  it('hands the page one record of three lines to each folder that stayed, in UTF-16 with a byte order mark', () => {
    const bytes = stayedText([
      { kind: 'kept', row: 'models', folder: 'D:\\Ateli\u00e9r' },
      { kind: 'failed', row: 'gallery', folder: 'D:\\g' },
    ]);
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xfe]);
    expect(bytes.subarray(2).toString('utf16le').split('\r\n')).toEqual([
      'kept',
      'models',
      'D:\\Ateli\u00e9r',
      'failed',
      'gallery',
      'D:\\g',
      '',
    ]);
  });

  it('puts the measured size first, in kilobytes rounded up, and writes none when nothing was measured', () => {
    const lines = (bytes: Buffer): string[] => bytes.subarray(2).toString('utf16le').split('\r\n');
    const stayed = [{ kind: 'kept', row: 'models', folder: 'D:\\m' }] as const;
    expect(lines(stayedText(stayed, 1025)).slice(0, 4)).toEqual(['freed', '2', '', 'kept']);
    expect(lines(stayedText(stayed, 0))[0]).toBe('kept');
    expect(lines(stayedText(stayed))[0]).toBe('kept');
  });
});
