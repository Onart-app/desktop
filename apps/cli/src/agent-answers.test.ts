import { afterEach, describe, expect, it } from 'vitest';

import { subcommandsOf, pathOf } from './help-render.ts';
import { buildProgram } from './program.ts';
import { runCli } from './program.ts';
import { stopFakeStudio } from './testing/fake-studio.ts';
import {
  actionsOf,
  callTool,
  POISON,
  refusingStudio,
  sampleStudio,
} from './testing/sample-studio.ts';
import { ONART_TOOLS, TOOLS } from './mcp/server.ts';

import type { Command } from 'commander';

afterEach(stopFakeStudio);

/** Every place on the PC an answer names: a drive path, a WSL path or a share. */
const PATHS =
  /(?:(?<![A-Za-z])[A-Za-z]:[\\/]|\/mnt\/[a-z]\/|\\\\{1,2}[^\\\s"']+\\{1,2})[^\s"',;)]*/g;

/** The paths of `text` that are not a picture's: a picture's path is the answer an agent asks for. */
const placesIn = (text: string): string[] =>
  (text.match(PATHS) ?? []).filter((path) => !/\.(?:png|jpe?g|webp)$/i.test(path));

/** Every text in `value` as the agent reads it: JSON a text holds is opened, so a path is read with its own backslashes. */
const textsIn = (value: unknown): string[] => {
  if (typeof value === 'string') {
    try {
      const opened: unknown = JSON.parse(value);
      return typeof opened === 'object' && opened !== null ? textsIn(opened) : [value];
    } catch {
      // not JSON: the line is read as it stands
      return [value];
    }
  }
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).flatMap(textsIn);
  }
  return [];
};

/** What no answer an agent reads may hold: a folder of the PC, or the anonymous session. */
const refusedIn = (value: unknown): string[] =>
  textsIn(typeof value === 'string' ? value.split('\n') : value).flatMap((text) => [
    ...placesIn(text),
    ...(/anonymous|incognito/i.test(text) ? ['the anonymous session'] : []),
  ]);

/** What each operand is given, by its name; a command's own row (`path:name`) wins. */
const OPERANDS: Readonly<Record<string, string>> = {
  id: 'frm_0123456789',
  frame: 'frm_0123456789',
  frm: 'frm_0123456789',
  ids: 'frm_0123456789',
  turn: 'trn_0123456789',
  procedure: 'frames.list',
  folder: `E:\\${POISON}\\folder`,
  path: `E:\\${POISON}\\folder`,
  files: `E:\\${POISON}\\a.png`,
  args: 'like',
  'cancel:id': 'job_0123456789',
  'skip:id': 'job_0123456789',
  'jobs:id': 'job_0123456789',
  'project.undelete:id': 'prj_0123456789',
  'prompts.profiles:action': 'list',
  'settings.set:value': 'true',
  'settings.set:key': 'theme',
  'board.note.edit:id': 'nte_0123456789',
  'board.note.rm:id': 'nte_0123456789',
  'preset.delete:id': 'pre_0123456789',
};

/** The options a command cannot run without. */
const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  size: ['--model', 'demo'],
  'project.move': ['--workspace', 'demo'],
  'frames.crop': ['--rect', '0,0,1,1'],
  'board.place': ['--at', '1,1'],
  'board.note.add': ['--at', '1,1'],
};

/**
 * Commands the walk leaves out, each with why: they start or stop the studio's own processes or wait on a stream the fake does not
 * serve; their answers are the shapes the other rows prove.
 */
const LEFT_OUT: Readonly<Record<string, string>> = {
  up: 'starts the studio',
  down: 'stops the studio',
  where: 'its answer is the path the agent typed, in the other form',
};

/** The two generic doors take a procedure of the agent's own choosing: each is walked on one that names folders. */
const API_CALLS: Readonly<Record<string, Record<string, unknown>>> = {
  api_read: { procedure: 'storage.usage' },
  api_change: { procedure: 'projects.undelete', input: { id: 'prj_0123456789' } },
};

/** `onart api` on the same two. */
const API_ARGVS: readonly (readonly string[])[] = [
  ['api', 'storage.usage'],
  ['api', 'projects.undelete', '{"id":"prj_0123456789"}'],
];

const walk = (command: Command): Command[] => [command, ...subcommandsOf(command).flatMap(walk)];

const program = buildProgram(
  { env: {}, cwd: 'E:\\x', stdout: () => undefined, stderr: () => undefined },
  { done: () => undefined, plain: () => undefined, help: () => undefined },
);

/** The commands that run something: every leaf and each group that has an action of its own. */
const commands = subcommandsOf(program)
  .flatMap(walk)
  .filter((command) => !Object.hasOwn(LEFT_OUT, pathOf(command).join(' ')));

/** The argument list that runs `command` with every operand given. */
const argvOf = (command: Command): string[] => {
  const path = pathOf(command);
  const key = path.join('.');
  return [
    ...path,
    ...command.registeredArguments.map(
      (argument) => OPERANDS[`${key}:${argument.name()}`] ?? OPERANDS[argument.name()] ?? 'demo',
    ),
    ...(REQUIRED[key] ?? []),
  ];
};

/** One run of `argv` as an agent makes it (the short answer), with what it printed on both streams. */
const runShort = async (
  argv: readonly string[],
  url: string,
): Promise<{ exitCode: number; text: string }> => {
  let text = '';
  const exitCode = await runCli(argv, {
    env: { ONART_URL: url },
    cwd: 'E:\\MyStudio',
    pollMs: 10,
    secondMs: 20,
    stdout: (chunk) => (text += chunk),
    stderr: (chunk) => (text += chunk),
  });
  return { exitCode, text };
};

/**
 * The studio the walk asks: one that answers every procedure with a sample of its output (`answer`), or one that refuses every
 * procedure with a message and a detail naming a folder (`failure`).
 */
const studioOf = async (
  door: 'answer' | 'failure',
): Promise<{ url: string; unsampled: string[] }> =>
  door === 'answer' ? sampleStudio() : { url: await refusingStudio(), unsampled: [] };

describe.each(['answer', 'failure'] as const)(
  'what an agent reads of the PC and of the session: a %s',
  (door) => {
    it('every command names no folder and no session', async () => {
      const { url, unsampled } = await studioOf(door);
      const faults: string[] = [];
      let ended = 0;
      for (const argv of [...commands.map(argvOf), ...API_ARGVS]) {
        const ran = await runShort(argv, url);
        ended += ran.exitCode === 0 ? 1 : 0;
        faults.push(...refusedIn(ran.text).map((fault) => `${argv.join(' ')}: ${fault}`));
      }
      expect(commands.length).toBeGreaterThan(100);
      expect(unsampled).toEqual([]);
      // an answer is read where the studio answers: a walk of refusals alone would prove nothing
      expect(door === 'answer' ? ended : Number.POSITIVE_INFINITY).toBeGreaterThan(60);
      expect([...new Set(faults)]).toEqual([]);
    });

    it('every MCP tool names no folder and no session', async () => {
      const { url } = await studioOf(door);
      const faults: string[] = [];
      let answered = 0;
      for (const definition of [...TOOLS, ...ONART_TOOLS]) {
        const actions = actionsOf(definition);
        for (const action of actions.length === 0 ? [undefined] : actions) {
          const result = await callTool(definition, action, url, API_CALLS[definition.name]);
          answered += result.isError === true ? 0 : 1;
          faults.push(
            ...refusedIn(result).map((fault) => `${definition.name} ${String(action)}: ${fault}`),
          );
        }
      }
      expect(door === 'answer' ? answered : Number.POSITIVE_INFINITY).toBeGreaterThan(40);
      expect([...new Set(faults)]).toEqual([]);
    });
  },
);
