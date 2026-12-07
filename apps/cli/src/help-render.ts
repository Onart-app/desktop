import { documentationOf } from './help-notes.ts';

import type { Command, Option } from 'commander';

/** The most notes `--help` shows; `onart skill --reference` shows all of them. */
const SHOWN_NOTES = 2;

/** The names from the root to `command`: `['project', 'add']`. */
export const pathOf = (command: Command): string[] => {
  const names: string[] = [];
  for (let at: Command = command; at.parent !== null; at = at.parent) {
    names.unshift(at.name());
  }
  return names;
};

/** The subcommands a reader sees (commander's own `help` is not one). */
export const subcommandsOf = (command: Command): Command[] =>
  command.commands.filter((sub) => sub.name() !== 'help');

/** `<id>` for a required argument, `[id]` for an optional one, `[id...]` / `<id...>` for a variadic. */
const argumentsOf = (command: Command): string =>
  command.registeredArguments
    .map((argument) => {
      const name = `${argument.name()}${argument.variadic ? '...' : ''}`;
      return argument.required ? `<${name}>` : `[${name}]`;
    })
    .join(' ');

/** `onart project add <slug>`: the path and the arguments, no options. */
function usageOf(command: Command): string {
  const args = argumentsOf(command);
  return ['onart', ...pathOf(command), ...(args === '' ? [] : [args])].join(' ');
}

/** The usage line of a refused input: the usage, `[options]` when the command has any, `<sub>` for a group. */
export function usageLineOf(command: Command): string {
  const usage = usageOf(command);
  if (command.parent === null) {
    return 'onart <word> --help';
  }
  if (subcommandsOf(command).length > 0) {
    return runsItself(command) ? usage : `${usage} <sub>`;
  }
  return optionRows(command).length > 0 ? `${usage} [options]` : usage;
}

const shown = new WeakMap<Command, readonly string[]>();

/**
 * Makes `command`'s help list the program's global option `long` (`--yes`, `--full`) among its own: the root takes such a flag
 * wherever it stands, so the command cannot register it again, yet its reader needs to see it there.
 */
export function showsGlobal(command: Command, long: string): Command {
  shown.set(command, [...(shown.get(command) ?? []), long]);
  return command;
}

const rootOf = (command: Command): Command =>
  command.parent === null ? command : rootOf(command.parent);

const globalOptions = (command: Command): Option[] =>
  rootOf(command).options.filter(
    (option) => shown.get(command)?.includes(option.long ?? '') === true,
  );

/** The option rows a reader sees: flags and phrase. */
const optionRows = (command: Command): { flags: string; help: string }[] =>
  [...command.options, ...globalOptions(command)]
    .filter((option: Option) => !option.hidden)
    .map((option) => ({ flags: option.flags, help: option.description }));

const optionLine = ({ flags, help }: { flags: string; help: string }): string =>
  help === '' ? flags : `${flags}  ${help}`;

/** Whether the command runs something of its own (a group like `llm` does, one like `project` only holds subcommands). */
const runsItself = (command: Command): boolean =>
  (command as unknown as { _actionHandler: unknown })._actionHandler !== null;

/**
 * Layer 1: the command's phrase and a line per subcommand — its name, arguments and phrase. A command that also runs itself says so
 * on the first line.
 */
function layerOne(command: Command): string {
  const subs = subcommandsOf(command);
  const heading = usageOf(command);
  const lines = subs.map((sub) => {
    const args = argumentsOf(sub);
    return `${sub.name()}${args === '' ? '' : ` ${args}`}  ${sub.summary() || sub.description()}`;
  });
  return [
    `${heading}${runsItself(command) ? '' : ' <sub>'}: ${command.summary() || command.description()}`,
    ...(runsItself(command) ? optionRows(command).map(optionLine) : []),
    ...lines,
    `Next: ${heading} <sub> --help`,
    '',
  ].join('\n');
}

/** Layer 2: the usage, the phrase, an option a line, at most two notes and one example. */
function layerTwo(command: Command): string {
  const { notes = [], example } = documentationOf(command);
  const options = optionRows(command);
  return [
    usageLineOf(command),
    command.description(),
    ...options.map(optionLine),
    ...notes.slice(0, SHOWN_NOTES),
    ...(example === undefined ? [] : [`Example: ${example}`]),
    '',
  ].join('\n');
}

/** What `--help` prints for `command`: layer 1 when it has subcommands, else layer 2. */
export const helpFor = (command: Command): string =>
  subcommandsOf(command).length > 0 ? layerOne(command) : layerTwo(command);

/** The deepest command `argv` names: subcommand words followed, an option's value skipped, stopping at the first argument. */
export function resolveCommand(program: Command, argv: readonly string[]): Command {
  let at = program;
  for (let index = 0; index < argv.length; index += 1) {
    const word = argv[index] ?? '';
    if (word === '--') {
      break;
    }
    if (word.startsWith('-')) {
      const flag = word.split('=')[0] ?? word;
      const named = (one: Option): boolean => one.short === flag || one.long === flag;
      const option = at.options.find(named) ?? program.options.find(named);
      if (!word.includes('=') && option !== undefined && (option.required || option.optional)) {
        index += 1;
      }
      continue;
    }
    const sub = subcommandsOf(at).find(
      (one) => one.name() === word || one.aliases().includes(word),
    );
    if (sub === undefined) {
      break;
    }
    at = sub;
  }
  return at;
}

/** The lines of one command and everything under it for the reference: heading, phrase, notes, options, example. */
function referenceLines(command: Command): string[] {
  const { notes = [], example } = documentationOf(command);
  const args = argumentsOf(command);
  const path = pathOf(command).join(' ');
  const heading = `- \`onart ${path}${args === '' ? '' : ` ${args}`}\`${command.description() === '' ? '' : ` — ${command.description()}`}`;
  return [
    heading,
    ...notes.map((note) => `  ${note}`),
    ...optionRows(command).map(optionLine),
    ...(example === undefined ? [] : [`  Example: ${example}`]),
    ...subcommandsOf(command).flatMap(referenceLines),
  ];
}

/**
 * The commands of `onart` as markdown, read from commander itself: each command with its arguments, what it does, its notes
 * and options, subcommands under it. Nothing here is written by hand, so it cannot fall behind the code.
 */
export function commandReference(program: Command): string {
  const root = optionRows(program).map(optionLine);
  return [
    '## Commands (every command prints one JSON object)',
    ...root,
    ...subcommandsOf(program).flatMap(referenceLines),
  ].join('\n');
}
