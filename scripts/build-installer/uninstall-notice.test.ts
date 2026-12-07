import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PRODUCT_NAME } from '../../packages/contracts/src/product.ts';
import { en } from '../../packages/i18n/src/en/index.ts';
import { uk } from '../../packages/i18n/src/uk/index.ts';

import { POINTER_FILE } from './guards.ts';
import { macro } from './guards-macro.ts';
import { includeContent, nsisString } from './plan.ts';

describe('guards.nsh: the line that says where the root stays (rule 9)', () => {
  const remove = macro('customRemoveFiles');
  const at = remove.findIndex(
    (one) => one.startsWith('nsExec::') && one.includes('ONART_INSTALL_DIR'),
  );
  const line = remove[at] ?? '';

  it('comes after the removal and the PATH step, not on an upgrade, quiet only for an explicit /S, and only reads', () => {
    expect(at).toBeGreaterThan(remove.indexOf('RMDir "$INSTDIR"'));
    expect(at).toBeGreaterThan(remove.findIndex((one) => one.includes('$$env:ONART_CMD_DIR')));
    const guard = remove.lastIndexOf('${IfNot} ${isUpdated}', at);
    expect(remove.slice(guard, at).join('\n')).toContain('${GetOptions} $R0 "/S" $R1');
    expect(line).not.toMatch(/Remove-Item|Set-Content|Out-File|\b(del|rd|rmdir|Delete)\b/i);
  });

  it('shows the notice in a box of the uninstaller’s own, after the step and only without an explicit /S', () => {
    // A box the started PowerShell opens is a window of another process: the uninstaller waits on it with no bound, the
    // progress page stands still, and the uninstall never reaches its registry entry until someone finds that box.
    const shown = remove.findIndex((one) => one.startsWith('MessageBox '));
    expect(shown).toBeGreaterThan(at);
    expect(remove[shown]).toBe(
      'MessageBox MB_OK|MB_ICONINFORMATION "$(onartUnRootLine) $R3" /SD IDOK',
    );
    expect(remove.slice(at, shown)).toContain('${If} $R1 != "1"');
    expect(remove.slice(at, shown)).toContain('FileReadUTF16LE $R2 $R3');
  });

  it('takes its words from the installer words of both languages, the folder after them, and builds no English in PowerShell', () => {
    const include = includeContent();
    for (const [lcid, words] of [
      [1033, en.installer.uninstall.rootLine],
      [1058, uk.installer.uninstall.rootLine],
    ] as const) {
      expect(words.length).toBeGreaterThan(20);
      expect(include).toContain(
        `LangString onartUnRootLine ${String(lcid)} "${nsisString(words)}"`,
      );
      // The words end where the folder starts: the box puts the path after them.
      expect(words).toMatch(/:$/);
    }
    expect(uk.installer.uninstall.rootLine).not.toBe(en.installer.uninstall.rootLine);
    // PowerShell only writes the folder: no sentence of the notice is spelled in it.
    expect(line).not.toMatch(/removed|stay|touched|Write-Output/);
    expect(line).toContain('WriteAllText($$env:ONART_LINE_FILE, $$r,');
  });

  it.skipIf(process.platform !== 'win32')(
    'writes only the root the pointer gives, an earlier build’s data folder or the default root, and nothing when the pointer cannot be read',
    () => {
      const script = (/-Command "(.*)"`$/.exec(line)?.[1] ?? '')
        .replaceAll('$$', '$')
        .replaceAll('${PRODUCT_NAME}', PRODUCT_NAME);
      const home = mkdtempSync(join(tmpdir(), 'guards-home-'));
      const install = mkdtempSync(join(tmpdir(), 'guards-install-'));
      const lineFile = join(home, 'root-line.txt');
      const said = (pointer: string | undefined): string => {
        rmSync(join(install, POINTER_FILE), { force: true });
        rmSync(lineFile, { force: true });
        if (pointer !== undefined) writeFileSync(join(install, POINTER_FILE), pointer);
        const env = { ONART_INSTALL_DIR: install, ONART_LINE_FILE: lineFile, USERPROFILE: home };
        execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
          env: { ...process.env, ...env },
        });
        // The box reads the file, UTF-16 past its BOM: a root outside ASCII would come through the console mangled.
        const bytes = readFileSync(lineFile);
        expect(bytes.readUInt16LE(0)).toBe(0xfeff);
        const written = bytes.subarray(2).toString('utf16le');
        expect(written).not.toMatch(/[\r\n]/);
        return written;
      };
      try {
        expect(said('{ "root": "D:\\\\Studio" }')).toBe('D:\\Studio');
        expect(said('{ "root": "D:\\\\Ateliér ŁÓDŹ" }')).toBe('D:\\Ateliér ŁÓDŹ');
        expect(said('\uFEFF{ "dataDir": "D:\\\\Old\\\\data" }')).toBe('D:\\Old\\data');
        expect(said(undefined)).toBe(join(home, PRODUCT_NAME));
        // A pointer that cannot be read leaves no folder to name: the file is empty and the box is not shown.
        expect(said('not json')).toBe('');
      } finally {
        rmSync(home, { recursive: true, force: true });
        rmSync(install, { recursive: true, force: true });
      }
    },
  );
});
