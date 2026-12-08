import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { NSIS_INCLUDE } from './guards.ts';
import { UNINSTALL_PAGE, includeContent } from './plan.ts';
import { ROW_FIELDS } from './uninstall/offer.ts';

/** The lines NSIS runs of `file`: trimmed, without blank and comment lines. */
const codeOf = (file: string): string[] =>
  readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith(';'));

const lines = codeOf(UNINSTALL_PAGE);
const guards = codeOf(NSIS_INCLUDE);

/** The lines between `start` and the next `end`. */
const body = (code: readonly string[], start: string, end: string): string[] => {
  const at = code.indexOf(start);
  expect(at, start).toBeGreaterThanOrEqual(0);
  return code.slice(at + 1, code.indexOf(end, at));
};
const fn = (name: string): string[] => body(lines, `Function ${name}`, 'FunctionEnd');
const UPDATED = '${If} ${isUpdated}';
const SCRIPT = '"$INSTDIR\\resources\\node\\node.exe" "$INSTDIR\\resources\\uninstall\\offer.ts"';

describe('uninstall-page.nsh: the wizard’s page offers, and only the offer script removes', () => {
  it('defines its functions where the stock script inserts the page, after MUI2 and the plugin folders, so it compiles', () => {
    const functions = body(lines, '!macro onartOfferFunctions', '!macroend');
    const defined = lines.filter((line) => line.startsWith('Function '));
    expect(defined.length).toBeGreaterThan(0);
    expect(defined.every((line) => functions.includes(line))).toBe(true);
  });

  it('opens on the choice page with no welcome page, bringing in the Modern UI interface the functions name, and heads the removal page', () => {
    // the welcome page was the first Modern UI page and so declared the interface; without it the macro does
    expect(body(lines, '!macro customUnWelcomePage', '!macroend')).toEqual([
      '!insertmacro MUI_INTERFACE',
      '!insertmacro onartOfferFunctions',
      'UninstPage custom un.OnartOfferCreate un.OnartOfferLeave',
      '!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.OnartProgressShow',
    ]);
    expect(lines.join('\n')).not.toContain('MUI_UNPAGE_WELCOME');
    expect(fn('un.OnartProgressShow')).toEqual([
      '!insertmacro MUI_HEADER_TEXT "$(onartUnProgressTitle)" "$(onartUnProgressSubtitle)"',
    ]);
  });

  it('reads the rows in the fields the offer script writes them', () => {
    const define = lines.find((line) => line.startsWith('!define ONART_ROW_FIELDS '));
    expect(Number(define?.split(' ')[2])).toBe(ROW_FIELDS);
  });

  it('removes nothing itself and never the install folder: the one removal is the offer script on the ticked keys, not on an upgrade', () => {
    expect(lines.join('\n')).not.toMatch(/RMDir|\bDelete\s+"?\$INSTDIR/i);
    const execs = lines.filter((line) => line.startsWith('nsExec::'));
    expect(execs).toHaveLength(3); // the list, the stop, the removal
    expect(execs.every((line) => line.includes(SCRIPT))).toBe(true);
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

  it('draws the page with a counting line before it runs the list script, which waits a bounded time and, when it fails, leaves the program’s row and says the rest is not listed', () => {
    const create = fn('un.OnartOfferCreate');
    expect(create.some((line) => line.startsWith('nsExec::'))).toBe(false);
    expect(create.indexOf('nsDialogs::Show')).toBeGreaterThan(
      create.findIndex((line) => line.startsWith('${NSD_CreateLabel}')),
    );
    expect(create.some((line) => line.startsWith('${NSD_CreateTimer} un.OnartOfferCount'))).toBe(
      true,
    );
    const count = fn('un.OnartOfferCount');
    const list = count.find((line) => line.startsWith('nsExec::')) ?? '';
    expect(list).toMatch(/^nsExec::ExecToStack \/TIMEOUT=\$\{ONART_LIST_TIMEOUT_MS\} /);
    expect(list).toContain(' list --install ');
    expect(
      Number(
        lines.find((line) => line.startsWith('!define ONART_LIST_TIMEOUT_MS '))?.split(' ')[2],
      ),
    ).toBeGreaterThan(0);
    // a list that failed, ran out of its time or came back empty leaves the program's row, ticked and fixed, and the line saying the
    // rest could not be listed; the page never moves on by itself, and no list file is left to tick anything else
    const unlisted = count.slice(count.indexOf('onartOfferUnlisted:'));
    expect(unlisted).toContain('${NSD_Check} $onartBox');
    expect(unlisted).toContain('EnableWindow $onartBox 0');
    expect(unlisted.join('\n')).toContain('$(onartUnUnlisted)');
    expect(unlisted).toContain('Delete $onartListFile');
    expect(count.filter((line) => line === 'Goto onartOfferUnlisted')).toHaveLength(3);
    expect(count.join('\n')).not.toMatch(/WM_COMMAND|onartOfferSkip/);
    // the program alone is a page of its own row, not a skipped page
    expect(count).toContain('${If} $onartCount < 1');
    expect(create.join('\n')).not.toContain('FileExists');
  });

  it('runs the ticked removal before the app’s own files go, so the script and node.exe are still there', () => {
    const remove = body(guards, '!macro customRemoveFiles', '!macroend');
    const offered = remove.indexOf('Call un.OnartRemoveOffered');
    expect(offered).toBeGreaterThanOrEqual(0);
    expect(offered).toBeLessThan(remove.findIndex((line) => line.startsWith('Delete ')));
  });

  it('is never shown on an upgrade; every row opens ticked, the program’s tick disabled and a kept row’s never given', () => {
    expect(fn('un.OnartOfferCreate').slice(0, 3)).toEqual([UPDATED, 'Abort', '${EndIf}']);
    // a silent run shows no page either
    expect(fn('un.OnartOfferCreate').slice(3, 6)).toEqual(['${If} ${Silent}', 'Abort', '${EndIf}']);
    const add = fn('un.OnartAddRow');
    const branches = add.slice(add.indexOf('${If} $onartKey == "program"'));
    const program = branches.slice(0, branches.indexOf('${ElseIf} $onartKept != ""'));
    expect(program).toContain('${NSD_Check} $onartBox');
    expect(program).toContain('EnableWindow $onartBox 0');
    const kept = branches.slice(program.length, branches.indexOf('${Else}'));
    expect(kept).toContain('EnableWindow $onartBox 0');
    expect(kept.join('\n')).not.toContain('NSD_Check');
    const other = branches.slice(branches.indexOf('${Else}'));
    expect(other).toContain('${NSD_Check} $onartBox');
    expect(other).not.toContain('EnableWindow $onartBox 0');
    // the folder under a row is greyed, and a long one is clipped
    expect(add.join('\n')).toMatch(/SS_PATHELLIPSIS[\s\S]*SetCtlColors \$0 0x808080 transparent/);
  });

  it('holds no byte above 0x7f, because the stock build reads it as ANSI', () => {
    expect(readFileSync(UNINSTALL_PAGE).every((byte) => byte < 0x80)).toBe(true);
  });
});

describe('uninstall-page.nsh: the studio stops before anything is removed', () => {
  const stop = fn('un.OnartStopStudio');
  const check = body(guards, '!macro customCheckAppRunning', '!macroend');

  it('asks the offer script to stop this install’s studio, with the install folder alone, and quits with nothing removed when it will not', () => {
    const exec = stop.find((line) => line.startsWith('nsExec::')) ?? '';
    expect(exec).toMatch(/^nsExec::ExecToLog \/TIMEOUT=\$\{ONART_STOP_TIMEOUT_MS\} /);
    expect(exec).toContain(`${SCRIPT} stop --install "$INSTDIR" --log "\${ONART_STOP_LOG}"`);
    expect(exec).not.toMatch(/--data-dir|taskkill|Stop-Process/); // the script reads the data folder from the install's own records
    const box =
      'MessageBox MB_RETRYCANCEL|MB_ICONSTOP "$(onartUnNotStopped)" /SD IDCANCEL IDRETRY onartStopAgain';
    const failed = stop.slice(stop.indexOf('${If} $0 != 0'));
    expect(failed).toContain('SetErrorLevel 2');
    // each reason the script wrote is shown in the details before the box
    expect(failed.indexOf('DetailPrint "$2"')).toBeGreaterThan(0);
    expect(failed.indexOf('DetailPrint "$2"')).toBeLessThan(failed.indexOf(box));
    // Cancel, and a silent run, quit; Retry runs the stop again, with nothing removed in between
    expect(failed.indexOf('Quit')).toBeGreaterThan(failed.indexOf(box));
    expect(stop.slice(0, stop.indexOf(exec))).toContain('onartStopAgain:');
    expect(stop.join('\n')).not.toMatch(/Delete|RMDir|Call un\.OnartRemoveOffered/);
  });

  it('is the stock check’s place for the uninstaller only: an upgrade waits as before, and the installer keeps the stock check', () => {
    const at = guards.indexOf('!macro customCheckAppRunning');
    expect(guards[at - 1]).toBe('!ifdef BUILD_UNINSTALLER');
    expect(guards[guards.indexOf('!macroend', at) + 1]).toBe('!endif');
    expect(check.slice(0, 2)).toEqual([UPDATED, 'Sleep 300']);
    expect(check).toContain('Call un.OnartStopStudio');
    // the stop is called from nowhere else, so nothing reaches it ahead of the stock check's turn
    expect(guards.join('\n').split('Call un.OnartStopStudio')).toHaveLength(2);
  });
});

describe('uninstall-page.nsh: the finish page says what was freed and names what stayed', () => {
  it('sets the stock finish page’s title, button and text from the size the removal measured and the records it wrote, in the words of the trees', () => {
    expect(body(lines, '!macro customUninstallPage', '!macroend')).toEqual([
      '!define MUI_FINISHPAGE_TITLE "$(onartUnFinishTitle)"',
      '!define MUI_FINISHPAGE_BUTTON "$(onartUnDone)"',
      '!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.OnartFinishShow',
    ]);
    const finish = fn('un.OnartFinishShow').join('\n');
    expect(finish).toContain('$PLUGINSDIR\\stayed.txt');
    expect(fn('un.OnartFreedLine').join('\n')).toContain('$(onartUnFreed)');
    for (const word of [
      'onartUnLeft',
      'onartUnLeftOthers',
      'onartUnLeftFailed',
      'onartUnSharedWhy',
    ]) {
      expect(finish).toContain(`$(${word})`);
    }
    // what was freed is the figure the removal wrote (the file's "freed" record), never a sum the page made: with none, no line
    expect(finish).toContain('${If} $onartTemp == "freed"');
    expect(lines.join('\n')).not.toContain('onartFreed');
    // the program's files go right after the script, by name: its listed size is added, so a full uninstall reads on the finish page
    // the figure the choice page promised
    const freed = fn('un.OnartFreedLine');
    expect(freed).toContain('StrCpy $onartTotal $onartProgramKb');
    expect(freed).toContain('IntOp $onartTotal $onartTotal + $0');
    expect(fn('un.OnartAddRow')).toContain('StrCpy $onartProgramKb $onartKb');
    // only a row another copy needs gets the reason, and the choice page marks exactly those
    expect(finish).toContain('ReadINIStr $onartTemp2 "$PLUGINSDIR\\offer.ini" shared $onartKey');
    const add = fn('un.OnartAddRow');
    const branches = add.slice(add.indexOf('${If} $onartKey == "program"'));
    const kept = branches.slice(
      branches.indexOf('${ElseIf} $onartKept != ""'),
      branches.indexOf('${Else}'),
    );
    expect(kept).toContain('WriteINIStr "$PLUGINSDIR\\offer.ini" shared $onartKey 1');
    expect(finish).toContain('${NSD_SetText} $mui.FinishPage.Text');
    const remove = fn('un.OnartRemoveOffered').join('\n');
    expect(remove).toContain('--result "$PLUGINSDIR\\stayed.txt"');
  });

  it('uses only words the generated include defines, both languages', () => {
    const include = includeContent(150, 70);
    const used = new Set(
      [...lines, ...guards].flatMap((line) =>
        [...line.matchAll(/\$\((onartUn\w+)\)/g)].map((match) => match[1] ?? ''),
      ),
    );
    expect(used.size).toBeGreaterThan(10);
    for (const name of used) {
      expect(include, name).toContain(`LangString ${name} 1033 `);
      expect(include, name).toContain(`LangString ${name} 1058 `);
    }
  });
});

describe('the uninstall never waits for ever', () => {
  const remove = body(guards, '!macro customRemoveFiles', '!macroend');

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

  it('waits for the PowerShell step after the files a bounded time, says it ran out, and goes on', () => {
    const limit = guards.find((line) => line.startsWith('!define ONART_STEP_TIMEOUT_MS '));
    expect(Number(limit?.split(' ')[2])).toBeGreaterThan(0);
    const steps = remove.flatMap((line, at) => (line.startsWith('nsExec::') ? [at] : []));
    expect(steps).toHaveLength(1);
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
