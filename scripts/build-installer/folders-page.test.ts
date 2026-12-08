import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { FOLDERS_PAGE, FOLDER_REFUSALS, INSTALLER_STRINGS, includeContent } from './plan.ts';

/** The page's script without comment lines and blank lines: what NSIS runs. */
const page = readFileSync(FOLDERS_PAGE, 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith(';'));

/** The lines of the function `name`, between `Function name` and its `FunctionEnd`. */
const fn = (name: string): string[] => {
  const start = page.indexOf(`Function ${name}`);
  expect(start, `Function ${name}`).toBeGreaterThanOrEqual(0);
  return page.slice(start + 1, page.indexOf('FunctionEnd', start));
};

/** The lines of `body` from `open` to the `${EndIf}` that closes it. */
const block = (body: readonly string[], open: string): string[] => {
  const start = body.indexOf(open);
  expect(start, open).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let at = start; at < body.length; at++) {
    const line = body[at] ?? '';
    if (/^\$\{If(Not)?\}/.test(line)) depth++;
    if (line === '${EndIf}' && --depth === 0) return body.slice(start, at + 1);
  }
  throw new Error(`${open} is never closed`);
};

describe('the folder page: its refusals are the table', () => {
  const judge = fn('OnartJudge');

  it('words each reason of the table by its own LangString, and no other', () => {
    const word = fn('OnartReasonWord');
    const cases = word.flatMap((line, at) =>
      line.startsWith('${Case}') ? [[line, word[at + 1]] as const] : [],
    );
    expect(cases).toEqual(
      FOLDER_REFUSALS.map(({ reason, string }) => [
        `\${Case} "${reason}"`,
        `StrCpy $0 "$(${string})"`,
      ]),
    );
    const names = new Set(INSTALLER_STRINGS.map(({ name }) => name));
    for (const { string } of FOLDER_REFUSALS) expect(names.has(string), string).toBe(true);
  });

  it('refuses each field only for the reasons the table gives it', () => {
    const gives = (reason: string, lines: readonly string[]): boolean =>
      lines.some(
        (line) =>
          line === `StrCpy $2 "${reason}"` ||
          (line.startsWith('!insertmacro onartRefuseWithin') && line.endsWith(`"${reason}"`)),
      );
    const within = (open: string): string[] =>
      judge.flatMap((line, at) => (line === open ? block(judge.slice(at), open) : []));
    const heavyOnly = within('${If} $1 == "heavy"');
    const onartOnly = within('${If} $1 == "onart"');
    for (const { reason, fields } of FOLDER_REFUSALS) {
      if (reason === 'full') continue; // the Onart folder's own judge says it, asked under the "onart" field alone
      const both = fields.includes('onart') && fields.includes('heavy');
      const anywhere = gives(reason, judge);
      expect(anywhere, reason).toBe(true);
      if (!both && fields.includes('heavy')) expect(gives(reason, heavyOnly), reason).toBe(true);
      if (!both && fields.includes('onart')) expect(gives(reason, onartOnly), reason).toBe(true);
      if (both) {
        expect(gives(reason, heavyOnly), reason).toBe(false);
        expect(gives(reason, onartOnly), reason).toBe(false);
      }
    }
    expect(onartOnly).toContain('Call OnartFolderProblem');
    // a folder longer than the include's limit for its field: the Onart folder's from the packed files, the second's from the engine
    const long = judge.indexOf('${If} $3 > $4');
    expect(block(judge, '${If} $3 > $4')).toEqual([
      '${If} $3 > $4',
      'StrCpy $2 "long"',
      'Goto onartJudged',
      '${EndIf}',
    ]);
    expect(judge.slice(long - 5, long)).toEqual([
      'StrLen $3 $0',
      'StrCpy $4 ${ONART_FOLDER_MAX_LENGTH}',
      '${If} $1 == "heavy"',
      'StrCpy $4 ${ONART_HEAVY_MAX_LENGTH}',
      '${EndIf}',
    ]);
    expect(includeContent(140, 70)).toContain('!define ONART_FOLDER_MAX_LENGTH 140\r\n');
    expect(includeContent(140, 70)).toContain('!define ONART_HEAVY_MAX_LENGTH 70\r\n');
    // a network drive (GetDriveTypeW 4) is no drive of this PC: refused as a path, for both fields
    expect(block(judge, '${If} $3 == 4')).toEqual([
      '${If} $3 == 4',
      'StrCpy $2 "path"',
      'Goto onartJudged',
      '${EndIf}',
    ]);
  });

  it('turns Install on only when neither field is refused, and a leave never installs past a refusal', () => {
    const check = fn('OnartFoldersCheck');
    const on = check.indexOf('EnableWindow $onartFoldersTemp 1');
    expect(check.slice(on - 3, on + 3)).toEqual([
      'GetDlgItem $onartFoldersTemp $HWNDPARENT 1',
      '${If} $onartOnartReason == ""',
      '${AndIf} $onartHeavyReason == ""',
      'EnableWindow $onartFoldersTemp 1',
      '${Else}',
      'EnableWindow $onartFoldersTemp 0',
    ]);
    // a refusal's words go on the line under its own field
    for (const field of ['Onart', 'Heavy']) {
      const open = `\${If} $onart${field}Reason == ""`;
      const words = block(check, open);
      expect(words).toContain(`Push $onart${field}Reason`);
      expect(check[check.indexOf(open) + words.length]).toBe(
        `\${NSD_SetText} $onart${field}Line $onartFoldersTemp`,
      );
    }
    const leave = fn('OnartFoldersLeave');
    expect(leave).toEqual([
      'Call OnartFoldersCheck',
      '${If} $onartOnartReason != ""',
      '${OrIf} $onartHeavyReason != ""',
      'Abort',
      '${EndIf}',
      'Call OnartTakeFolders',
    ]);
  });
});

describe('the folder page: its fields', () => {
  it('starts on the Onart folder in the user folder and its heavy folder in it, the second following the first', () => {
    const create = fn('OnartFoldersCreate');
    expect(block(create, '${If} $onartOnart == ""')).toEqual([
      '${If} $onartOnart == ""',
      'StrCpy $onartOnart "$PROFILE\\${PRODUCT_NAME}"',
      'StrCpy $onartHeavy "$onartOnart\\${ONART_HEAVY_FOLDER}"',
      'StrCpy $onartFollowed $onartHeavy',
      '${EndIf}',
    ]);
    // the second field takes the first's new folder only while it holds what following gave it last
    expect(block(fn('OnartOnartChanged'), '${If} $onartFoldersTemp == $onartFollowed')).toEqual([
      '${If} $onartFoldersTemp == $onartFollowed',
      'StrCpy $onartFollowed "$onartOnart\\${ONART_HEAVY_FOLDER}"',
      '${NSD_SetText} $onartHeavyField $onartFollowed',
      '${EndIf}',
    ]);
    expect(fn('OnartHeavyChanged')).not.toContain('StrCpy $onartFollowed');
  });

  it('installs the program into the Onart folder’s program folder', () => {
    expect(fn('OnartTakeFolders')).toContain(
      'StrCpy $INSTDIR "$onartOnart\\${ONART_PROGRAM_FOLDER}"',
    );
  });

  it('notes each chosen folder that is missing or empty, so the uninstaller removes it when it is empty again', () => {
    const take = fn('OnartTakeFolders');
    for (const [chosen, made] of [
      ['$onartOnart', '$onartMadeOnart'],
      ['$onartHeavy', '$onartMadeHeavy'],
    ] as const) {
      // a return to the page takes the folders again: an earlier choice is never noted
      expect(take.indexOf(`StrCpy ${made} ""`)).toBeLessThan(take.indexOf(`Push ${chosen}`));
      const asked = take.indexOf(`Push ${chosen}`);
      expect(take.slice(asked, asked + 6)).toEqual([
        `Push ${chosen}`,
        'Call OnartEmptyFolder',
        'Pop $onartFoldersTemp',
        '${If} $onartFoldersTemp == 1',
        `StrCpy ${made} ${chosen}`,
        '${EndIf}',
      ]);
    }
    // a missing folder is empty; one that lists any name but its own two is not
    const empty = fn('OnartEmptyFolder');
    expect(empty.indexOf('StrCpy $1 1')).toBeLessThan(
      empty.indexOf('${If} ${FileExists} "$0\\*.*"'),
    );
    const named = empty.indexOf('StrCpy $1 0');
    expect(empty.slice(named - 3, named)).toEqual([
      'StrCmp $3 "" onartEmptyListed',
      'StrCmp $3 "." onartEmptyNext',
      'StrCmp $3 ".." onartEmptyNext',
    ]);
  });

  it('shows no page on an update or over a registered install, so their folders stay', () => {
    expect(page).toContain('Page custom OnartFoldersCreate OnartFoldersLeave');
    const create = fn('OnartFoldersCreate');
    expect(create.slice(0, 3)).toEqual(['${If} ${isUpdated}', 'Abort', '${EndIf}']);
    const registered = create.indexOf('${If} $onartFoldersTemp != ""');
    // the stock install-mode page before it has set the folder from /D= when given: the registered one is put back
    expect(create.slice(registered, registered + 4)).toEqual([
      '${If} $onartFoldersTemp != ""',
      'StrCpy $INSTDIR $onartFoldersTemp',
      'Abort',
      '${EndIf}',
    ]);
    expect(create.slice(3, registered).join('\n')).toContain(
      'ReadRegStr $onartFoldersTemp HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation',
    );
  });

  it('reads every word from a LangString of the generated include and is ASCII', () => {
    const names = new Set(INSTALLER_STRINGS.map(({ name }) => name));
    const used = [...page.join('\n').matchAll(/\$\(([^)]+)\)/g)].map((match) => match[1] ?? '');
    for (const name of used) if (!name.startsWith('^')) expect(names.has(name), name).toBe(true);
    expect(readFileSync(FOLDERS_PAGE).every((byte) => byte < 0x80)).toBe(true);
    expect(page.join('\n')).not.toMatch(/"[A-Za-z]:\\/);
  });
});
