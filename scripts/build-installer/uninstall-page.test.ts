import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { NSIS_INCLUDE } from './guards.ts';
import { UNINSTALL_PAGE } from './plan.ts';

/** The lines NSIS runs of `file`: trimmed, without blank and comment lines. */
const codeOf = (file: string): string[] =>
  readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith(';'));

const lines = codeOf(UNINSTALL_PAGE);

/** The lines between `start` and the next `end`. */
const body = (code: readonly string[], start: string, end: string): string[] => {
  const at = code.indexOf(start);
  expect(at, start).toBeGreaterThanOrEqual(0);
  return code.slice(at + 1, code.indexOf(end, at));
};
const fn = (name: string): string[] => body(lines, `Function ${name}`, 'FunctionEnd');
const UPDATED = '${If} ${isUpdated}';

describe('uninstall-page.nsh: the wizard’s page offers, and only the offer script removes', () => {
  it('defines its functions where the stock script inserts the page, after MUI2 and the plugin folders, so it compiles', () => {
    const functions = body(lines, '!macro onartOfferFunctions', '!macroend');
    const defined = lines.filter((line) => line.startsWith('Function '));
    expect(defined.length).toBeGreaterThan(0);
    expect(defined.every((line) => functions.includes(line))).toBe(true);
    expect(body(lines, '!macro customUnWelcomePage', '!macroend')).toEqual([
      '!insertmacro MUI_UNPAGE_WELCOME',
      '!insertmacro onartOfferFunctions',
      'UninstPage custom un.OnartOfferCreate un.OnartOfferLeave',
    ]);
  });

  it('removes nothing itself and never the install folder: the one removal is the offer script on the ticked keys, not on an upgrade', () => {
    expect(lines.join('\n')).not.toMatch(/RMDir|\bDelete\s+"?\$INSTDIR/i);
    const execs = lines.filter((line) => line.startsWith('nsExec::'));
    expect(execs).toHaveLength(2);
    const script =
      '"$INSTDIR\\resources\\node\\node.exe" "$INSTDIR\\resources\\uninstall\\offer.ts"';
    expect(execs.every((line) => line.includes(script))).toBe(true);
    const remove = fn('un.OnartRemoveOffered');
    expect(remove.slice(0, 3)).toEqual([UPDATED, 'Return', '${EndIf}']);
    expect(remove.find((line) => line.startsWith('nsExec::'))).toContain(
      'apply --install "$INSTDIR" --keys-file',
    );
  });

  it('waits for the removal script a bounded time, says so in the details when it ran out, and goes on with the app’s files', () => {
    const remove = fn('un.OnartRemoveOffered');
    const exec = remove.find((line) => line.startsWith('nsExec::')) ?? '';
    expect(exec).toMatch(/^nsExec::ExecToLog \/TIMEOUT=\$\{ONART_REMOVE_TIMEOUT_MS\} /);
    const limit = lines.find((line) => line.startsWith('!define ONART_REMOVE_TIMEOUT_MS '));
    expect(Number(limit?.split(' ')[2])).toBeGreaterThan(0);
    expect(remove).toContain('${If} $0 == "timeout"');
    expect(remove).toContain('DetailPrint "$(onartUnRemovalTimedOut)"');
    expect(remove).not.toContain('Abort'); // nothing stops the uninstall: the caller's app files go next
  });

  it('runs the ticked removal before the app’s own files go, so the script and node.exe are still there', () => {
    const remove = body(codeOf(NSIS_INCLUDE), '!macro customRemoveFiles', '!macroend');
    const offered = remove.indexOf('Call un.OnartRemoveOffered');
    expect(offered).toBeGreaterThanOrEqual(0);
    expect(offered).toBeLessThan(remove.findIndex((line) => line.startsWith('Delete ')));
  });

  it('is never shown on an upgrade, and ticks no row itself: the only state it sets takes the checkbox off', () => {
    expect(fn('un.OnartOfferCreate').slice(0, 3)).toEqual([UPDATED, 'Abort', '${EndIf}']);
    expect(lines.filter((line) => line.includes('LVM_SETITEMSTATE'))).toHaveLength(1);
    expect(fn('un.OnartNoTick').join('\n')).toMatch(
      /\*\$onartStruct\(i 8, i \$onartIndex, i 0, i 0, i \$\{LVIS_STATEIMAGEMASK\}/,
    );
  });

  it('holds no byte above 0x7f, because the stock build reads it as ANSI', () => {
    expect(readFileSync(UNINSTALL_PAGE).every((byte) => byte < 0x80)).toBe(true);
  });
});

describe('the uninstall never waits for ever', () => {
  const code = codeOf(NSIS_INCLUDE);
  const remove = body(code, '!macro customRemoveFiles', '!macroend');

  it('starts no program that opens a window: nobody answering the uninstaller’s own window could end the wait', () => {
    for (const file of [NSIS_INCLUDE, UNINSTALL_PAGE]) {
      const execs = codeOf(file).filter((line) => line.startsWith('nsExec::'));
      expect(execs.length, file).toBeGreaterThan(0);
      for (const exec of execs) {
        expect(exec, file).not.toMatch(
          /Windows\.Forms|MessageBox|Out-GridView|Read-Host|\bpause\b/i,
        );
      }
    }
  });

  it('waits for each PowerShell step after the files a bounded time, says which ran out, and goes on', () => {
    const limit = code.find((line) => line.startsWith('!define ONART_STEP_TIMEOUT_MS '));
    expect(Number(limit?.split(' ')[2])).toBeGreaterThan(0);
    const steps = remove.flatMap((line, at) => (line.startsWith('nsExec::') ? [at] : []));
    expect(steps).toHaveLength(2);
    for (const at of steps) {
      expect(remove[at]).toMatch(/^nsExec::ExecToLog \/TIMEOUT=\$\{ONART_STEP_TIMEOUT_MS\} /);
      expect(remove.slice(at + 1, at + 4)).toEqual([
        'Pop $R0',
        '${If} $R0 == "timeout"',
        expect.stringMatching(/^DetailPrint "\$\(onartUn\w+TimedOut\)"$/),
      ]);
    }
    expect(remove.join('\n')).not.toMatch(/\bAbort\b|\bQuit\b/);
  });

  it('steps past a Run value it fails to delete and names it, so the loop never comes back to it', () => {
    const at = remove.findIndex((line) => line.startsWith('DeleteRegValue HKCU '));
    expect(remove[at - 1]).toBe('ClearErrors');
    const failed = remove.slice(at + 1, remove.indexOf('${EndIf}', at));
    expect(failed[0]).toBe('${If} ${Errors}');
    expect(failed).toContain('IntOp $R0 $R0 + 1');
    expect(failed).toContain('DetailPrint "$(onartUnRunValueKept) $R2"');
  });
});
