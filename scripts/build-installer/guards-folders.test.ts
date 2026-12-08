import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  INSTALL_FOLDERS_FILE,
  InstallFoldersSchema,
} from '../../packages/contracts/src/install-folders.ts';

import { code, macro } from './guards-macro.ts';
import { INSTALLED_FOLDERS, MADE_FOLDER_VALUES } from './guards.ts';
import { INSTALLER_DEFINES } from './plan.ts';

/** The lines of the function `name` of `guards.nsh`. */
const fn = (name: string): string[] => {
  const start = code.indexOf(`Function ${name}`);
  expect(start, `Function ${name}`).toBeGreaterThanOrEqual(0);
  return code.slice(start, code.indexOf('FunctionEnd', start));
};

describe('guards.nsh: the handoff of the two folders (rule 13)', () => {
  const hand = fn('OnartHandFolders');
  const script = hand.find((line) => line.startsWith('nsExec::ExecToLog')) ?? '';

  it('is written only by a fresh install, into resources, which the uninstaller removes with everything in it', () => {
    expect(macro('customInstall').slice(4, 7)).toEqual([
      '${If} $onartHeavy != ""',
      'Call OnartHandFolders',
      '${EndIf}',
    ]);
    expect(hand).toContain(
      'System::Call \'Kernel32::SetEnvironmentVariable(t "ONART_FOLDERS_FILE", t "$INSTDIR\\resources\\${ONART_FOLDERS_FILE}")i\'',
    );
    expect(INSTALLED_FOLDERS).toContain('resources');
    expect(INSTALLER_DEFINES.ONART_FOLDERS_FILE).toBe(INSTALL_FOLDERS_FILE);
    // the init sets both folders empty, so an update or a run over a registered install hands nothing
    const init = macro('customInit');
    expect(init[init.indexOf('StrCpy $onartOnart ""') + 1]).toBe('StrCpy $onartHeavy ""');
  });

  it.skipIf(process.platform !== 'win32')(
    'writes a file the app reads, for folders with a quote, a space and Cyrillic in them',
    () => {
      const scratch = mkdtempSync(join(tmpdir(), 'onart-handoff-'));
      try {
        const file = join(scratch, INSTALL_FOLDERS_FILE);
        const onart = join(scratch, "it's my Onart");
        const heavy = join(scratch, 'Моделі $x');
        const command = (/-Command "(.*)"`$/.exec(script)?.[1] ?? '').replaceAll('$$', '$');
        execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
          env: { ...process.env, ONART_FOLDERS_FILE: file, ONART_ONART: onart, ONART_HEAVY: heavy },
        });
        expect(InstallFoldersSchema.parse(JSON.parse(readFileSync(file, 'utf8')))).toEqual({
          onart,
          heavy,
        });
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    },
  );
});

describe('guards.nsh: the folders a fresh install made (rule 14)', () => {
  it('carries each over an update, and removes each last by a plain RMDir, not on an upgrade', () => {
    const install = macro('customInstall');
    const init = macro('customInit');
    for (const [value, variable] of [
      ['MadeHeavyFolder', '$onartMadeHeavy'],
      ['MadeOnartFolder', '$onartMadeOnart'],
    ] as const) {
      expect(MADE_FOLDER_VALUES).toContain(value);
      // the old uninstaller an update runs deletes the install's key: the value is read before and written back after
      expect(init).toContain(`ReadRegStr ${variable} HKCU "\${INSTALL_REGISTRY_KEY}" ${value}`);
      const written = install.indexOf(
        `WriteRegStr SHELL_CONTEXT "\${INSTALL_REGISTRY_KEY}" ${value} "${variable}"`,
      );
      expect(install[written - 1]).toBe(`\${If} ${variable} != ""`);
      expect(written).toBeGreaterThan(install.indexOf('Call OnartHandFolders'));
    }
    const remove = macro('customRemoveFiles');
    const made = (line: string): boolean =>
      line.startsWith('ReadRegStr $R0 SHELL_CONTEXT') &&
      line.includes('Made') &&
      !line.includes('Programs');
    const read = remove.flatMap((line, at) =>
      made(line) ? [[line.split(' ').at(-1), ...remove.slice(at + 1, at + 4)]] : [],
    );
    expect(read).toEqual(
      MADE_FOLDER_VALUES.map((value) => [value, '${If} $R0 != ""', 'RMDir "$R0"', '${EndIf}']),
    );
    const first = remove.findIndex((line) => line.includes(MADE_FOLDER_VALUES[0] ?? '-'));
    expect(remove[first - 1]).toBe('${IfNot} ${isUpdated}');
    expect(first).toBeGreaterThan(remove.indexOf('RMDir "$INSTDIR"'));
  });
});
