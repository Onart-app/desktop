import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PRODUCT_NAME } from '../../packages/contracts/src/product.ts';
import { POINTER_FILE as SHELL_POINTER_FILE } from '../../apps/shell/src/data-folder.ts';

import { INSTALLER_STRINGS, REQUIREMENTS_PAGE } from './plan.ts';
import {
  INSTALLED_FOLDERS,
  INSTALLER_WRITTEN_FILES,
  KEPT_FILES,
  POINTER_FILE,
  NSIS_INCLUDE,
  installedFiles,
  uninstallerName,
  unlistedEntries,
} from './guards.ts';

/** The script without comment lines and blank lines: what NSIS runs. */
const code = readFileSync(NSIS_INCLUDE, 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith(';') && !line.startsWith('#'));
const text = code.join('\n');

/** The lines of the macro `name`, between `!macro name` and its `!macroend`. */
const macro = (name: string): string[] => {
  const start = code.indexOf(`!macro ${name}`);
  expect(start, `!macro ${name}`).toBeGreaterThanOrEqual(0);
  return code.slice(start + 1, code.indexOf('!macroend', start));
};

const EXE = '${APP_EXECUTABLE_FILENAME}';

describe('guards.nsh: the uninstaller (rule 1 and 2)', () => {
  const remove = macro('customRemoveFiles');

  it('never removes the install folder recursively, anywhere in the script', () => {
    expect(text).not.toMatch(/RMDir\s+\/r\s+"?\$INSTDIR"?\s*$/im);
    expect(text).not.toMatch(/RMDir\s+\/r\s+"?\$INSTDIR\\?"?\s*$/im);
    for (const line of code.filter((l) => /^RMDir\b/i.test(l))) {
      if (line.includes('-updater')) continue; // customInstall: the installer-store folder, no /r.
      // The one folder besides the install's own: the AppData parent the install made (rule 10), plain RMDir, only when empty.
      if (line === 'RMDir "$LOCALAPPDATA\\Programs"') continue;
      // And the default folder the stock init made, taken away again when the install is refused (rule 11).
      if (line === 'RMDir "$LOCALAPPDATA\\Programs\\${PRODUCT_NAME}"') continue;
      expect(line).toMatch(/^RMDir (\/r )?"\$INSTDIR(\\[a-z]+)?"$/);
    }
  });

  it('removes recursively only the folders that are on the installed list', () => {
    const recursive = remove
      .filter((line) => /^RMDir\s+\/r\b/i.test(line))
      .map((line) => /^RMDir\s+\/r\s+"\$INSTDIR\\([^"\\]+)"$/i.exec(line)?.[1]);
    expect(recursive.sort()).toEqual([...INSTALLED_FOLDERS].sort());
  });

  it('deletes exactly the installed files and the uninstaller, each by its name under $INSTDIR', () => {
    const deleted = remove
      .filter((line) => /^Delete\s+"\$INSTDIR\\/i.test(line))
      .map((line) => /^Delete\s+"\$INSTDIR\\([^"\\]+)"$/i.exec(line)?.[1]);
    const expected = [
      ...installedFiles(PRODUCT_NAME),
      ...INSTALLER_WRITTEN_FILES,
      uninstallerName(PRODUCT_NAME),
    ].map((name) =>
      name === `${PRODUCT_NAME}.exe`
        ? EXE
        : name === uninstallerName(PRODUCT_NAME)
          ? '${UNINSTALL_FILENAME}'
          : name,
    );
    expect(deleted.sort()).toEqual(expected.sort());
    // No wildcard, no folder, no other root.
    expect(remove.filter((line) => /^Delete\b/i.test(line) && /[*?]/.test(line))).toEqual([]);
  });

  it('ends with a plain RMDir of the install folder, which only succeeds on an empty one', () => {
    const plain = remove.filter((line) => /^RMDir\b/i.test(line) && !line.includes('/r'));
    expect(plain).toEqual(['RMDir "$INSTDIR"', 'RMDir "$LOCALAPPDATA\\Programs"']);
  });

  it('does nothing to files unless the folder holds the installed executable and app.asar', () => {
    const first = remove.findIndex((line) => line.startsWith('Delete'));
    const guard = remove.findIndex((line) => line.includes(`$INSTDIR\\resources\\app.asar`));
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(guard).toBeLessThan(first);
    expect(remove.some((line) => line.includes(`"$INSTDIR\\${EXE}"`))).toBe(true);
  });

  it('leaves the data folder alone: no path under $INSTDIR names a data, gallery, engine or model folder', () => {
    expect(text).not.toMatch(/\$INSTDIR\\(data|gallery|engines?|models?|output)\b/i);
  });

  it('removes the HKCU Run values that start this install’s executable, not on an upgrade', () => {
    const joined = remove.join('\n');
    expect(joined).toContain('Software\\Microsoft\\Windows\\CurrentVersion\\Run');
    expect(joined).toMatch(/EnumRegValue \$R2 HKCU /);
    expect(joined).toMatch(/DeleteRegValue HKCU /);
    expect(joined).not.toMatch(/DeleteRegKey/);
    expect(joined).not.toMatch(/HKLM/);
    expect(joined).toContain(`"$INSTDIR\\${EXE}"`);
    const updated = remove.indexOf('${IfNot} ${isUpdated}');
    expect(updated).toBeGreaterThan(0);
    expect(updated).toBeLessThan(remove.findIndex((l) => l.startsWith('EnumRegValue')));
  });
});

describe('guards.nsh: the installer (rules 3 and 4)', () => {
  const init = macro('customInit');

  it('guesses no drive: it sets no folder of its own, so a stick or a card reader at E: is never the default', () => {
    expect(text).not.toContain('StrCpy $INSTDIR ');
    expect(text).not.toMatch(/"[A-Za-z]:\\/);
  });

  it('refuses a registered install folder without the app sub-folder name, so it is never appended to (rule 7)', () => {
    const guard = init.findIndex((line) => line === '${StrContains} $1 "${APP_FILENAME}" $0');
    expect(guard).toBeGreaterThan(init.findIndex((line) => line.startsWith('ReadRegStr $0 HKLM')));
    expect(init[guard - 1]).toBe('${If} $0 != ""');
    const refusal = init.slice(guard, init.indexOf('${If} ${Silent}')).join('\n');
    expect(refusal).toContain('${If} $1 == ""');
    expect(refusal).toMatch(/SetErrorLevel 2\s+Quit/);
    expect(guard).toBeLessThan(init.indexOf('${If} ${Silent}'));
  });

  it('refuses a silent install into a foreign folder with exit code 2, before anything is written', () => {
    const silent = init.slice(init.indexOf('${If} ${Silent}'));
    expect(silent.join('\n')).toMatch(/Call OnartFolderProblem[\s\S]*SetErrorLevel 2\s+Quit/);
  });

  it('checks the folder the stock script installs into, and turns the Install button off', () => {
    const verify = code.slice(
      code.indexOf('Function .onVerifyInstDir'),
      code.indexOf('FunctionEnd', code.indexOf('Function .onVerifyInstDir')),
    );
    const joined = verify.join('\n');
    expect(joined).toContain('${StrContains} $1 "${APP_FILENAME}" $0');
    expect(joined).toContain('StrCpy $0 "$0\\${APP_FILENAME}"');
    expect(joined).toContain('Call OnartFolderProblem');
    expect(joined).toContain('Abort');
  });

  it('accepts an empty folder or an earlier Onart install: registry, or the executable and its uninstaller', () => {
    const start = code.indexOf('Function OnartFolderProblem');
    const body = code.slice(start, code.indexOf('FunctionEnd', start)).join('\n');
    expect(body).toContain('${IfNot} ${FileExists} "$0\\*.*"');
    expect(body).toContain('ReadRegStr $2 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation');
    expect(body).toContain('ReadRegStr $2 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation');
    expect(body).toContain(`\${FileExists} "$0\\${EXE}"`);
    expect(body).toContain('${AndIf} ${FileExists} "$0\\${UNINSTALL_FILENAME}"');
    expect(body).toContain('FindFirst $2 $3 "$0\\*.*"');
    expect(body).toContain('StrCpy $1 "full"');
  });

  it('accepts a folder whose entries are all leftovers of an uninstall (the pointer alone: the root is outside), so a reinstall works', () => {
    const start = code.indexOf('Function OnartFolderProblem');
    const body = code.slice(start, code.indexOf('FunctionEnd', start));
    const kept = body
      .map((line) => /^StrCmp \$3 "([^"]+)" onartFolderNext$/.exec(line)?.[1])
      .filter((name) => name !== undefined && name !== '.' && name !== '..');
    expect(kept.sort()).toEqual([...KEPT_FILES].sort());
  });

  it('lets a reinstall into a folder that holds the shell’s data folder pointer through', () => {
    const start = code.indexOf('Function OnartFolderProblem');
    const body = code.slice(start, code.indexOf('FunctionEnd', start));
    expect(body).toContain(`StrCmp $3 "${POINTER_FILE}" onartFolderNext`);
    // ... in the leftovers loop, before it reports a foreign entry.
    expect(body.findIndex((line) => line.includes(`"${POINTER_FILE}"`))).toBeLessThan(
      body.findIndex((line) => line === 'StrCpy $1 "full"'),
    );
  });

  it('is built only into the installer, not the uninstaller pass', () => {
    const header = macro('customHeader');
    expect(header[0]).toBe('!ifndef BUILD_UNINSTALLER');
    expect(header.at(-1)).toBe('!endif');
  });

  it('pairs every Push with a Pop in the macros that stock code runs in the middle of its own', () => {
    for (const name of ['customInit', 'customRemoveFiles']) {
      const lines = macro(name);
      const pushed = lines.filter((line) => /^Push\b/.test(line)).length;
      // a plugin call (nsExec) leaves its result on the stack: the Pop that takes it pairs with that, not with a Push
      const results = lines.filter((line) => line.startsWith('nsExec::')).length;
      const popped = lines.filter((line) => /^Pop\b/.test(line)).length;
      expect(popped - results, name).toBe(pushed);
    }
  });
});

describe('guards.nsh: the installer-store copy (rule 6)', () => {
  const install = macro('customInstall');

  it('deletes the copy of the installer on C: and its folder, without /r', () => {
    expect(install.slice(-4)).toEqual([
      '!ifdef APP_INSTALLER_STORE_FILE',
      'Delete "$LOCALAPPDATA\\${APP_INSTALLER_STORE_FILE}"',
      'RMDir "$LOCALAPPDATA\\${APP_PACKAGE_NAME}-updater"',
      '!endif',
    ]);
  });
});

describe('guards.nsh: the folder the install made in AppData (rule 10)', () => {
  const remove = macro('customRemoveFiles');

  it('is taken away only when this install made it, only from the default folder, only when empty, and not on an upgrade', () => {
    const at = remove.indexOf('RMDir "$LOCALAPPDATA\\Programs"');
    expect(at).toBeGreaterThan(0);
    expect(remove.slice(at - 4, at)).toEqual([
      '${IfNot} ${isUpdated}',
      'ReadRegStr $R0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MadeProgramsFolder',
      '${If} $R0 == "1"',
      '${AndIf} "$INSTDIR" == "$LOCALAPPDATA\\Programs\\${PRODUCT_NAME}"',
    ]);
  });

  it('notes that it made the folder only when its creation time is this install’s and the install went into it', () => {
    // The stock .onInit makes the folder before customInit runs, so "not there" can not be asked: its age is.
    const init = macro('customInit');
    const asked = init.findIndex(
      (line) => line.startsWith('nsExec::Exec') && line.includes('CreationTime'),
    );
    expect(asked).toBeGreaterThanOrEqual(0);
    expect(init.slice(asked + 1, asked + 4)).toEqual([
      'Pop $1',
      '${If} $1 == "1"',
      'StrCpy $onartProgramsNew 1',
    ]);
    const install = macro('customInstall');
    expect(install.slice(0, 3)).toEqual([
      '${If} $onartProgramsNew == 1',
      '${AndIf} "$INSTDIR" == "$LOCALAPPDATA\\Programs\\${PRODUCT_NAME}"',
      'WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MadeProgramsFolder "1"',
    ]);
  });
});

describe('guards.nsh: the folder the stock init made, when the install is refused (rule 11)', () => {
  const init = macro('customInit');
  const drop = (() => {
    const start = code.indexOf('Function OnartDropInitFolder');
    expect(start, 'Function OnartDropInitFolder').toBeGreaterThanOrEqual(0);
    return code.slice(start, code.indexOf('FunctionEnd', start));
  })();

  it('drops it before every refusal that quits, and only through a plain RMDir of the default folder when this run made it', () => {
    const quits = init.flatMap((line, at) => (line === 'Quit' ? [at] : []));
    expect(quits).toHaveLength(2);
    for (const at of quits) {
      expect(init.slice(at - 2, at + 1)).toEqual([
        'Call OnartDropInitFolder',
        'SetErrorLevel 2',
        'Quit',
      ]);
    }
    const removes = drop.filter((line) => /^RMDir\b/i.test(line));
    expect(removes).toEqual([
      'RMDir "$LOCALAPPDATA\\Programs\\${PRODUCT_NAME}"',
      'RMDir "$LOCALAPPDATA\\Programs"',
    ]);
    // The creation time is asked first and only its answer "1" lets the RMDir run; the installer leaves the folder before it.
    const asked = drop.findIndex((line) => line.includes('CreationTime'));
    expect(asked).toBeGreaterThanOrEqual(0);
    expect(drop.slice(asked + 1, asked + 4)).toEqual(['Pop $0', '${If} $0 == "1"', removes[0]]);
    expect(drop.indexOf('SetOutPath $TEMP')).toBeLessThan(asked);
  });

  it('takes the Programs folder away too only when this install made it, after its own folder', () => {
    const at = drop.indexOf('RMDir "$LOCALAPPDATA\\Programs"');
    expect(drop[at - 1]).toBe('${If} $onartProgramsNew == 1');
    expect(at).toBeGreaterThan(drop.indexOf('RMDir "$LOCALAPPDATA\\Programs\\${PRODUCT_NAME}"'));
  });
});

describe('guards.nsh: the onart command on the PATH (rule 8)', () => {
  const remove = macro('customRemoveFiles');

  it('takes the command folder (<install>\\resources\\cmd, the runtime layout’s) off the user PATH, and not on an upgrade', () => {
    const at = remove.findIndex((line) => line.includes('nsExec::ExecToLog'));
    expect(at).toBeGreaterThan(0);
    expect(remove[at - 1]).toContain('"$INSTDIR\\resources\\cmd"');
    expect(remove[at]).toContain('$$env:ONART_CMD_DIR');
    expect(remove[at]).toContain("'ExpandString'");
    expect(remove[at]).not.toMatch(/setx/i);
    expect(remove[at - 2]).toBe('${IfNot} ${isUpdated}');
  });

  it.skipIf(process.platform !== 'win32')(
    'removes only that entry from a scratch key, with a quote in the install path, and keeps the rest as stored',
    () => {
      const scratch = `Software\\OnartTest-${randomUUID()}`;
      const line = remove.find((one) => one.includes('nsExec::ExecToLog')) ?? '';
      const script = (/-Command "(.*)"`$/.exec(line)?.[1] ?? '')
        .replaceAll('$$', '$')
        .replace("OpenSubKey('Environment'", `OpenSubKey('${scratch}'`)
        .replace(/\[Environment\]::SetEnvironmentVariable\([^)]*\)/, '');
      const ps = (text: string, env: NodeJS.ProcessEnv = process.env): string =>
        execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', text], {
          env,
          encoding: 'utf8',
        });
      const hive = '[Microsoft.Win32.Registry]::CurrentUser';
      ps(
        `${hive}.CreateSubKey('${scratch}').SetValue('Path', '%USERPROFILE%\\bin;C:\\it''s\\resources\\cmd\\;D:\\x;', 'ExpandString')`,
      );
      try {
        ps(script, { ...process.env, ONART_CMD_DIR: "C:\\it's\\resources\\cmd" });
        const after = ps(
          `$k = ${hive}.OpenSubKey('${scratch}'); $k.GetValueKind('Path'); $k.GetValue('Path', $null, 'DoNotExpandEnvironmentNames')`,
        );
        expect(after.trim().split(/\r?\n/)).toEqual(['ExpandString', '%USERPROFILE%\\bin;D:\\x;']);
      } finally {
        ps(`${hive}.DeleteSubKeyTree('${scratch}', $false)`);
      }
    },
  );
});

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

  it.skipIf(process.platform !== 'win32')(
    'names the root the pointer gives, an earlier build’s data folder, the default root, or the pointer file when it cannot be read',
    () => {
      const script = (/-Command "(.*)"`$/.exec(line)?.[1] ?? '')
        .replaceAll('$$', '$')
        .replaceAll('${PRODUCT_NAME}', PRODUCT_NAME);
      const home = mkdtempSync(join(tmpdir(), 'guards-home-'));
      const install = mkdtempSync(join(tmpdir(), 'guards-install-'));
      const said = (pointer: string | undefined): string => {
        rmSync(join(install, POINTER_FILE), { force: true });
        if (pointer !== undefined) writeFileSync(join(install, POINTER_FILE), pointer);
        return execFileSync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', script],
          {
            env: {
              ...process.env,
              ONART_INSTALL_DIR: install,
              ONART_QUIET: '1',
              USERPROFILE: home,
            },
            encoding: 'utf8',
          },
        ).trim();
      };
      try {
        expect(said('{ "root": "D:\\\\Studio" }')).toMatch(/They stay in: D:\\Studio$/);
        expect(said('\uFEFF{ "dataDir": "D:\\\\Old\\\\data" }')).toMatch(
          /They stay in: D:\\Old\\data$/,
        );
        expect(said(undefined)).toMatch(
          new RegExp(`They stay in: ${join(home, PRODUCT_NAME).replaceAll('\\', '\\\\')}$`),
        );
        expect(said('not json')).toContain(`the folder named in ${join(install, POINTER_FILE)}`);
        expect(said(undefined)).toMatch(/^[\x20-\x7e]+$/);
      } finally {
        rmSync(home, { recursive: true, force: true });
        rmSync(install, { recursive: true, force: true });
      }
    },
  );
});

describe('guards.nsh: the script is ASCII, because the stock build reads it as ANSI', () => {
  it('holds no byte above 0x7f', () => {
    expect(readFileSync(NSIS_INCLUDE).every((byte) => byte < 0x80)).toBe(true);
  });
});

describe('the data folder pointer', () => {
  it('is the file the shell reads: one name, held equal', () => {
    expect(POINTER_FILE).toBe(SHELL_POINTER_FILE);
    expect(KEPT_FILES).toEqual([POINTER_FILE]);
  });

  it('is never installed and never deleted: not on the installed lists, not named by the uninstaller', () => {
    const everything = [
      ...installedFiles(PRODUCT_NAME),
      ...INSTALLED_FOLDERS,
      uninstallerName(PRODUCT_NAME),
    ];
    expect(everything).not.toContain(POINTER_FILE);
    // The uninstaller only reads it (rule 9): the one line that names it is the step that says where the root stays.
    const named = macro('customRemoveFiles').filter((one) => one.includes(POINTER_FILE));
    expect(
      named.every((one) => one.startsWith('nsExec::') && one.includes('ONART_INSTALL_DIR')),
    ).toBe(true);
    expect(macro('customInstall').join('\n')).not.toContain(POINTER_FILE);
    // A build whose win-unpacked held it would be refused as an unlisted name, never silently shipped.
    expect(unlistedEntries([POINTER_FILE], PRODUCT_NAME)).toEqual([POINTER_FILE]);
  });
});

describe('the installed names', () => {
  it('finds a name the lists do not have, and none for the real set', () => {
    const real = [...installedFiles(PRODUCT_NAME), ...INSTALLED_FOLDERS];
    expect(unlistedEntries(real, PRODUCT_NAME)).toEqual([]);
    expect(unlistedEntries([...real, 'z.dll', 'a.bin'], PRODUCT_NAME)).toEqual(['a.bin', 'z.dll']);
  });
});

describe('guards.nsh: the install asks only the folder, in the words of the trees', () => {
  it('fixes the install to the current user, so the stock install-mode page never shows', () => {
    expect(macro('customInstallMode')).toEqual(['StrCpy $isForceCurrentInstall "1"']);
  });

  it('reads the folder page paragraph, its field’s label and every other word from a LangString of the generated include', () => {
    expect(code).toContain('!define MUI_DIRECTORYPAGE_TEXT_TOP "$(onartFolderText)"');
    expect(code.join('\n')).toMatch(/TEXT_DESTINATION "\$\(onartFolderDestination\)"/);
    expect(INSTALLER_STRINGS.map(({ name }) => name)).toContain('onartFolderText');
  });
});

describe('requirements-page.nsh: the page asks nothing and blocks nothing', () => {
  const page = readFileSync(REQUIREMENTS_PAGE, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith(';'));
  const start = page.indexOf('!macro customWelcomePage');
  const body = page.slice(start + 1, page.indexOf('!macroend', start)).join('\n');

  it('is the one welcome page, skipped by an update, with no Abort, exec, field or registry read', () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(body).toContain('!insertmacro skipPageIfUpdated');
    expect(body).toContain('!insertmacro MUI_PAGE_WELCOME');
    expect(body).not.toMatch(/Abort|Exec|nsDialogs|NSD_|ReadReg|MessageBox|Quit|\$\{If\}/i);
    expect(page.filter((line) => line.startsWith('!insertmacro MUI_PAGE'))).toHaveLength(1);
  });
});
