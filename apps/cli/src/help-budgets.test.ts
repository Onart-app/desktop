import { describe, expect, it } from 'vitest';

import { groupsText } from './api-help.ts';
import { helpFor, pathOf, subcommandsOf } from './help-render.ts';
import { rootText } from './help-root.ts';
import { buildProgram } from './program.ts';

import type { Command } from 'commander';

/** The sizes the help layers hold, in bytes (spec: layer 0 and 1 and 2 at 1 KB, `run` at 2 KB, `onart api` at 600). */
const KB = 1024;
const BYTES_OF = { root: KB, group: KB, leaf: KB, run: 2 * KB, api: 600 } as const;
/** The longest phrase of an option (its flags come on top). */
const OPTION_LINE_MAX = 60;

const program = buildProgram(
  { env: {}, cwd: 'E:\\x', stdout: () => undefined, stderr: () => undefined },
  { done: () => undefined, plain: () => undefined, help: () => undefined },
);

const walk = (command: Command): Command[] => [command, ...subcommandsOf(command).flatMap(walk)];
const commands = subcommandsOf(program).flatMap(walk);
const nameOf = (command: Command): string => pathOf(command).join(' ');
const bytes = (text: string): number => Buffer.byteLength(text);

describe('help budgets', () => {
  it('layer 0 and the bare api fit their sizes', () => {
    expect(
      bytes(
        rootText('Running, engine ready, queue 1 running, 2 queued, default model qwen-image-2.1.'),
      ),
    ).toBeLessThanOrEqual(BYTES_OF.root);
    expect(bytes(groupsText())).toBeLessThanOrEqual(BYTES_OF.api);
  });

  it('every command of the program has its help within its size, a description and short option phrases', () => {
    const faults: string[] = [];
    for (const command of commands) {
      const name = nameOf(command);
      const size = bytes(helpFor(command));
      const limit =
        subcommandsOf(command).length > 0
          ? BYTES_OF.group
          : name === 'run'
            ? BYTES_OF.run
            : BYTES_OF.leaf;
      if (size > limit)
        faults.push(`${name}: help is ${String(size)} bytes, over ${String(limit)}`);
      if (command.description() === '') faults.push(`${name}: no description`);
      for (const option of command.options) {
        if (!option.hidden && option.description.length > OPTION_LINE_MAX)
          faults.push(`${name} ${option.flags}: phrase over ${String(OPTION_LINE_MAX)} characters`);
      }
    }
    expect(commands.length).toBeGreaterThan(0);
    expect(faults).toEqual([]);
  });

  it('no help text speaks of a person: the reader is the user', () => {
    const person = /\b(he|him|his|himself|she|her|hers|herself)\b/i;
    const faults = commands
      .filter((command) => person.test(helpFor(command)))
      .map((command) => `${nameOf(command)}: ${person.exec(helpFor(command))?.[0] ?? ''}`);
    expect(faults).toEqual([]);
  });
});
