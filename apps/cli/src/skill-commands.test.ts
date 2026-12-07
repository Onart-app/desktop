import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { subcommandsOf } from './help-render.ts';
import { buildProgram } from './program.ts';

import type { Command } from 'commander';

const program = buildProgram(
  { env: {}, cwd: 'E:\\x', stdout: () => undefined, stderr: () => undefined },
  { done: () => undefined, plain: () => undefined, help: () => undefined },
);

/** The command called `word` among the subcommands of `parent` (by name or alias). */
const find = (parent: Command, word: string): Command | undefined =>
  subcommandsOf(parent).find((one) => one.name() === word || one.aliases().includes(word));

/**
 * The commands a guide names, as the words after `onart` that read as command words: `onart project add <slug>` gives
 * `project add`; a word that is an option, a placeholder, a quoted text or a number is an argument and ends the path.
 */
function namedCommands(guide: string): string[][] {
  const found: string[][] = [];
  for (const match of guide.matchAll(/\bonart((?: [a-z][a-z-]*)+)/g)) {
    found.push((match[1] ?? '').trim().split(' '));
  }
  return found;
}

/** The commands `main.ts` runs before it builds the program: the MCP server, which owns stdout. */
const STANDALONE: readonly string[] = ['mcp'];

/** The first word of `path` that is no command (a command path stops at the first word the program does not know as a subcommand of a command that has some). */
function unknownWord(path: readonly string[]): string | undefined {
  if (STANDALONE.includes(path[0] ?? '')) {
    return undefined;
  }
  let at: Command = program;
  for (const word of path) {
    const next = find(at, word);
    if (next === undefined) {
      return subcommandsOf(at).length > 0 ? word : undefined;
    }
    at = next;
  }
  return undefined;
}

/** The guide an agent reads (`onart skill`): `skill/onart/SKILL.md`. */
const GUIDE = readFileSync(join(import.meta.dirname, '..', 'skill', 'onart', 'SKILL.md'), 'utf8');

describe('the agents’ guide', () => {
  it('names only commands the program has', () => {
    const missing = namedCommands(GUIDE).flatMap((path) => {
      const word = unknownWord(path);
      return word === undefined ? [] : [`onart ${path.join(' ')} (no command "${word}")`];
    });
    expect(missing, 'commands of skill/onart/SKILL.md the program does not register').toEqual([]);
  });

  it('refuses a command the program does not have', () => {
    expect(unknownWord(['models', 'frobnicate'])).toBe('frobnicate');
    expect(unknownWord(['frobnicate'])).toBe('frobnicate');
    expect(unknownWord(['project', 'list'])).toBeUndefined();
  });
});
