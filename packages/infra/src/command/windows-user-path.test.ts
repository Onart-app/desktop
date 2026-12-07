import { randomUUID } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';

import { runPowerShell } from '../engine/powershell.ts';

import { makeWindowsUserPath, parseRegQuery } from './windows-user-path.ts';

describe('parseRegQuery', () => {
  it('reads an unexpanded expandable value, a plain one and an empty one', () => {
    const header = '\r\nHKEY_CURRENT_USER\\Environment\r\n';
    expect(
      parseRegQuery(
        `${header}    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin;C:\\${NON_LATIN_FOLDER};D:\\x\r\n\r\n`,
        'Path',
      ),
    ).toBe(`%USERPROFILE%\\bin;C:\\${NON_LATIN_FOLDER};D:\\x`);
    expect(parseRegQuery(`${header}    path    REG_SZ    C:\\a\r\n`, 'Path')).toBe('C:\\a');
    expect(parseRegQuery(`${header}    Path    REG_SZ\r\n`, 'Path')).toBe('');
    expect(parseRegQuery(`${header}    Path    REG_SZ    \r\n`, 'Path')).toBe('');
    expect(parseRegQuery(`${header}    Path    REG_SZ     C:\\a; \r\n`, 'Path')).toBe(' C:\\a; ');
  });

  it('finds nothing in the text of a missing value', () => {
    expect(
      parseRegQuery(
        'ERROR: The system was unable to find the specified registry key or value.\r\n',
        'Path',
      ),
    ).toBeUndefined();
  });
});

/** A folder name with a space and letters outside the PC's code page: the registry round trip must keep it whole. */
const NON_LATIN_FOLDER = 'Мої папки';

// The real registry code, on a scratch key of its own under HKCU (never `Environment`, never the user's PATH, no broadcast).
// One flat key, so deleting it leaves no parent behind.
const SCRATCH = `Software\\OnartTest-${randomUUID()}`;

describe.skipIf(process.platform !== 'win32')('makeWindowsUserPath on a scratch key', () => {
  afterEach(async () => {
    await runPowerShell(
      `[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('${SCRATCH}', $false)`,
    );
  });

  it('reads nothing, writes an expandable PATH that keeps %VARS%, reads it back and refuses a stale write', async () => {
    const path = makeWindowsUserPath({ subKey: SCRATCH, broadcast: false });
    const value = `%USERPROFILE%\\bin;C:\\${NON_LATIN_FOLDER};D:\\x`;
    expect(await path.read()).toBeUndefined();
    await path.write(value, undefined);
    expect(await path.read()).toBe(value);
    const kind = await runPowerShell(
      `[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${SCRATCH}').GetValueKind('Path')`,
    );
    expect(kind).toBe('ExpandString');
    await expect(path.write('C:\\other', undefined)).rejects.toThrow(/changed/);
    await path.write('C:\\next', value);
    expect(await path.read()).toBe('C:\\next');
  });

  it('reads a stored value through `reg` alone, and writes a PATH holding quotes of every kind', async () => {
    const path = makeWindowsUserPath({ subKey: SCRATCH, broadcast: false });
    const text = `C:\\it's;C:\\O’Brien;C:\\${NON_LATIN_FOLDER};`;
    await path.write(text, undefined);
    const noPowerShell = makeWindowsUserPath({
      subKey: SCRATCH,
      run: () => Promise.reject(new Error('the quick read started PowerShell')),
    });
    expect(await noPowerShell.read()).toBe(text);
    await path.write(`${text}D:\\x`, text);
    expect(await path.read()).toBe(`${text}D:\\x`);
  });
});
