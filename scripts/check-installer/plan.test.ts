import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  checkLayout,
  describeDiff,
  diffTrees,
  installArgs,
  parseRegValues,
  parseUninstallEntries,
  runValueData,
  sameTree,
  scratchProblem,
  startMenuLink,
  updaterDir,
  uninstallArgs,
} from './plan.ts';

const REPO = 'E:\\MyStudio';
const FRESH = { exists: false, empty: true };

describe('scratchProblem', () => {
  it('accepts a new or empty folder under .cache/tmp', () => {
    expect(scratchProblem(join(REPO, '.cache', 'tmp', 'check-1'), REPO, FRESH)).toBeUndefined();
    expect(
      scratchProblem(join(REPO, '.cache', 'tmp', 'check-1'), REPO, { exists: true, empty: true }),
    ).toBeUndefined();
  });

  it('refuses C:, a folder outside .cache/tmp, .cache/tmp itself, and a non-empty folder', () => {
    expect(scratchProblem('C:\\Users\\x\\scratch', REPO, FRESH)).toMatch(/C:/);
    for (const path of [
      'E:\\Studio',
      join(REPO, 'data'),
      join(REPO, '.cache'),
      join(REPO, '.cache', 'tmp'),
      join(REPO, '.cache', 'tmpx', 'a'),
    ]) {
      expect(scratchProblem(path, REPO, FRESH), path).toMatch(/not a folder under/);
    }
    expect(
      scratchProblem(join(REPO, '.cache', 'tmp', 'check-1'), REPO, { exists: true, empty: false }),
    ).toMatch(/not empty/);
  });
});

describe('command lines', () => {
  it('puts /D= last and unquoted, and pins per-user mode', () => {
    expect(installArgs('E:\\s\\Onart')).toEqual(['/S', '/currentuser', '/D=E:\\s\\Onart']);
    expect(installArgs('E:\\s\\Onart', true)).toEqual([
      '/S',
      '/currentuser',
      '--updated',
      '/D=E:\\s\\Onart',
    ]);
  });

  it('runs the uninstaller in place so the caller waits for it', () => {
    expect(uninstallArgs('E:\\s\\Onart')).toEqual(['/S', '_?=E:\\s\\Onart']);
  });

  it('writes the Run value as Electron does: the quoted executable, then the arguments', () => {
    expect(runValueData('E:\\s\\Onart\\Onart.exe', 'E:\\s\\data')).toBe(
      '"E:\\s\\Onart\\Onart.exe" --data-dir "E:\\s\\data"',
    );
  });

  it('names the installer-store folder after the product', () => {
    expect(updaterDir('C:\\L')).toBe(join('C:\\L', 'onart-updater'));
  });

  it('names the per-user Start Menu shortcut', () => {
    expect(startMenuLink('C:\\Users\\x\\AppData\\Roaming', 'Onart')).toBe(
      'C:\\Users\\x\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Onart.lnk',
    );
  });

  it('lays every folder under the scratch folder', () => {
    const layout = checkLayout('E:\\s');
    for (const dir of [layout.dataDir, layout.installDir, layout.foreignDir, layout.otherDir]) {
      expect(dir.startsWith('E:\\s\\')).toBe(true);
    }
  });
});

describe('reg query output', () => {
  const run = [
    '',
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
    '    OneDrive    REG_SZ    "C:\\OneDrive.exe" /background',
    '    Empty    REG_SZ    ',
    '    Count    REG_DWORD    0x1',
    '',
  ].join('\r\n');

  it('reads values of any type, with an empty one', () => {
    expect(parseRegValues(run)).toEqual({
      OneDrive: '"C:\\OneDrive.exe" /background',
      Empty: '',
      Count: '0x1',
    });
  });

  it('reads the uninstall entries with their display name and location, skipping bare keys', () => {
    const out = [
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{AAA}',
      '    DisplayName    REG_SZ    Onart',
      '    InstallLocation    REG_SZ    E:\\Studio',
      '    UninstallString    REG_SZ    "E:\\Studio\\Uninstall Onart.exe" /currentuser',
      '',
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Bare',
      '',
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Other',
      '    DisplayName    REG_SZ    Other thing',
      '',
    ].join('\n');
    expect(parseUninstallEntries(out)).toEqual([
      { key: '{AAA}', displayName: 'Onart', installLocation: 'E:\\Studio' },
      { key: 'Other', displayName: 'Other thing', installLocation: '' },
    ]);
    expect(parseUninstallEntries('')).toEqual([]);
  });
});

describe('tree comparison', () => {
  const a = new Map([
    ['x.txt', '1'],
    ['d', 'dir'],
    ['d/y.txt', '2'],
  ]);

  it('finds added, removed and changed paths and nothing for equal trees', () => {
    expect(sameTree(diffTrees(a, new Map(a)))).toBe(true);
    const b = new Map([
      ['x.txt', 'changed'],
      ['d', 'dir'],
      ['new.txt', '3'],
    ]);
    const diff = diffTrees(a, b);
    expect(diff).toEqual({ added: ['new.txt'], removed: ['d/y.txt'], changed: ['x.txt'] });
    expect(sameTree(diff)).toBe(false);
    expect(describeDiff(diff)).toBe('+new.txt -d/y.txt ~x.txt');
  });
});
