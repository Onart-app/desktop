import { wantsFull } from './answers.ts';
import {
  boardCommand,
  boardNoteAddCommand,
  boardNoteEditCommand,
  boardNoteRemoveCommand,
  boardPlaceCommand,
  boardResetCommand,
} from './board-commands.ts';
import { destroys, wordOf } from './confirm.ts';
import { document } from './help-notes.ts';
import { runOnStudio, wholeNumber } from './host.ts';

import type { BoardFlags } from './board-commands.ts';
import type { CommandHost } from './host.ts';
import type { Command } from 'commander';

const WORKSPACE = [
  '--workspace <name>',
  'the workspace (default: where it is, else the first)',
] as const;
const SECTION = [
  '--section <name>',
  'a section: a collection of the workspace (name or prj_…)',
] as const;
const AT = ['--at <x,y>', 'the top-left, in board units (like 120,-40)'] as const;

/** The flags of a board command with the global `--full` and `--yes` of the run. */
const flagsOf = (host: CommandHost, command: Command, own: BoardFlags): BoardFlags => ({
  ...own,
  full: wantsFull(host.program),
  ...wordOf(command),
});

/** Registers `onart board`, its `place`, `note add | edit | rm` and `reset`: the workspace's board of sections and notes. */
export function registerBoard(host: CommandHost): void {
  // the overview is the default subcommand, so `board --section <name>` reaches it and the options of `place`, `note add` and `reset`
  // are never taken by the parent (commander hands a parent the options that follow a subcommand's name)
  const board = host.program
    .command('board')
    .description('the workspace board: sections of frames, notes');
  board
    .command('show', { isDefault: true, hidden: true })
    .description('the sections and notes, or one section’s frames')
    .option(...WORKSPACE)
    .option('--section <name>', "one section's frames")
    .action(async (own: BoardFlags, self: Command) => {
      await runOnStudio(host, (ctx) => boardCommand(ctx, flagsOf(host, self, own)));
    });
  document(board, {
    example: 'onart board --section "People"',
    notes: [
      'One board per workspace: each collection is a section, laid out in rows; places are board units, `at` the top-left.',
      'Without --section: the sections `{ name, at, size, frames, moved }` and the notes. With it: that section’s frames `{ id, box, vote, star }`; --full lists all.',
    ],
  });
  board
    .command('place')
    .description('put a frame, a section or a note at a place')
    .argument('<what>', 'frm_…, a section name or nte_…')
    .requiredOption(...AT)
    .option(...SECTION)
    .option(...WORKSPACE)
    .action(async (what: string, own: BoardFlags, self: Command) => {
      await runOnStudio(host, (ctx) => boardPlaceCommand(ctx, what, flagsOf(host, self, own)));
    });
  const note = board.command('note').description('notes on the board');
  note
    .command('add')
    .description('write a note at a place')
    .argument('<text>', 'the note, plain text')
    .requiredOption(...AT)
    .option('--section <name>', 'put it in a section (it moves with it)')
    .option('--width <n>', 'its width in board units', wholeNumber(1))
    .option(...WORKSPACE)
    .action(async (text: string, own: BoardFlags, self: Command) => {
      await runOnStudio(host, (ctx) => boardNoteAddCommand(ctx, text, flagsOf(host, self, own)));
    });
  note
    .command('edit')
    .description('change a note’s text')
    .argument('<id>', 'nte_…')
    .argument('<text>', 'the new text')
    .action(async (id: string, text: string) => {
      await runOnStudio(host, (ctx) => boardNoteEditCommand(ctx, id, text));
    });
  note
    .command('rm')
    .description('delete a note')
    .argument('<id>', 'nte_…')
    .action(async (id: string) => {
      await runOnStudio(host, (ctx) => boardNoteRemoveCommand(ctx, id));
    });
  destroys(
    board
      .command('reset')
      .description('lay the board out again: moved places are lost')
      .option(...SECTION)
      .option(...WORKSPACE),
  ).action(async (own: BoardFlags, self: Command) => {
    await runOnStudio(host, (ctx) => boardResetCommand(ctx, flagsOf(host, self, own)));
  });
}
