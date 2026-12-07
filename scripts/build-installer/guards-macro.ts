import { readFileSync } from 'node:fs';

import { expect } from 'vitest';

import { NSIS_INCLUDE } from './guards.ts';

/** The script without comment lines and blank lines: what NSIS runs. */
export const code = readFileSync(NSIS_INCLUDE, 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith(';') && !line.startsWith('#'));

/** The lines of the macro `name`, between `!macro name` and its `!macroend`. */
export const macro = (name: string): string[] => {
  const start = code.indexOf(`!macro ${name}`);
  expect(start, `!macro ${name}`).toBeGreaterThanOrEqual(0);
  return code.slice(start + 1, code.indexOf('!macroend', start));
};
