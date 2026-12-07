import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, expectTypeOf, it } from 'vitest';

import type { DialogPort } from './ports.ts';

const HERE = import.meta.dirname;

/** The code of a source file, without its comments. */
const code = (...parts: string[]): string =>
  readFileSync(join(HERE, ...parts), 'utf8')
    .split('\n')
    .filter((line) => !/^\s*(\/?\*|\/\/)/.test(line))
    .join('\n');

/** The shell's sources that are not tests. */
const sources = (): string[] =>
  readdirSync(HERE).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'));

describe('every question and notice is a page in the app’s own window', () => {
  it('the ports, the Electron binding and the fakes hold no notice window and no native message box', () => {
    const files = [
      ['ports.ts'],
      ['electron-ports.ts'],
      ...readdirSync(join(HERE, 'testing'))
        .filter((name) => name.startsWith('fakes') && name.endsWith('.ts'))
        .map((name) => ['testing', name]),
    ];
    for (const file of files) {
      expect(code(...file), file.join('/')).not.toMatch(
        /\b(?:NoticePort|NoticeWindow|NoticePage|electronNotice|ConfirmOptions|ChooseOptions)\b|showMessageBox|showErrorBox/,
      );
    }
  });

  it('the folder and file pickers are the only native dialogs the Electron binding opens', () => {
    // the port offers nothing else (the type check holds it), and its binding calls nothing else
    expectTypeOf<keyof DialogPort>().toEqualTypeOf<'pickFolder' | 'pickFile'>();
    const calls = code('electron-ports.ts').match(/\bdialog\.\w+/g) ?? [];
    expect(new Set(calls)).toEqual(new Set(['dialog.showOpenDialog']));
  });

  it('only main.ts reaches the native error box, as the last resort when no window can be made', () => {
    const users = sources().filter((name) => /\bdialog\.showErrorBox\b/.test(code(name)));
    expect(users).toEqual(['main.ts']);
  });
});
