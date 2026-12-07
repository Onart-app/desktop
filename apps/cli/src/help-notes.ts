import type { Command } from 'commander';

/** What a command's help says beyond its usage line, phrase and options. */
export interface Documentation {
  /** One example call, shown last in `onart <command> --help`. */
  readonly example?: string;
  /**
   * Short lines for a reader who is about to call it: the first two are in `--help`, all of them in `onart skill --reference`.
   * A fact worth more than a line (a mask's format) goes first.
   */
  readonly notes?: readonly string[];
}

const documented = new WeakMap<Command, Documentation>();

/** Attaches `docs` to `command` (chain-friendly: returns the command). */
export function document(command: Command, docs: Documentation): Command {
  documented.set(command, docs);
  return command;
}

/** The documentation attached to `command`; none is `{}`. */
export const documentationOf = (command: Command): Documentation => documented.get(command) ?? {};
