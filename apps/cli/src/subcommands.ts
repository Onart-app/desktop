import { destroys, wordOf } from './confirm.ts';
import { runOnStudio } from './host.ts';

import type { YesFlags } from './confirm.ts';
import type { CommandHost } from './host.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { Command } from 'commander';

/**
 * The subcommand `name` of `parent`, made with `description` when no registration made it before. Commands of one word
 * (`frames`, `project`, `models`) are filled in by several registrars, each adding its own subcommands.
 */
export function commandNamed(parent: Command, name: string, description: string): Command {
  return (
    parent.commands.find((one) => one.name() === name) ??
    parent.command(name).description(description)
  );
}

/** A command that deletes the one thing its argument names, for good. */
interface YesCommand<Flags extends YesFlags> {
  readonly name: string;
  readonly description: string;
  /** The argument's usage (`<id>`) and its help. */
  readonly argument: readonly [usage: string, help: string];
  /** Adds the command's own options; `--yes` is the program's. */
  readonly options?: (command: Command) => Command;
  readonly run: (ctx: StudioContext, argument: string, flags: Flags) => Promise<CliOutcome>;
}

/** Registers a command under `parent` that takes the user's `--yes` and runs against the studio. */
export function yesCommand<Flags extends YesFlags>(
  host: CommandHost,
  parent: Command,
  spec: YesCommand<Flags>,
): void {
  const command = parent
    .command(spec.name)
    .description(spec.description)
    .argument(...spec.argument);
  destroys(spec.options?.(command) ?? command).action(
    async (argument: string, flags: Flags, self: Command) => {
      await runOnStudio(host, (ctx) => spec.run(ctx, argument, { ...flags, ...wordOf(self) }));
    },
  );
}
