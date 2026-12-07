import { destroys, wordOf } from './confirm.ts';
import {
  framesCommentCommand,
  framesGetCommand,
  framesListCommand,
  framesMoveCommand,
  framesPurgeCommand,
  framesTrashCommand,
  framesVoteCommand,
} from './frame-gallery.ts';
import { runOnStudio, wholeNumber } from './host.ts';
import {
  collectionDeleteCommand,
  profileDeleteCommand,
  projectPinCommand,
  projectRenameCommand,
  workspaceDeleteCommand,
  workspaceRenameCommand,
} from './library-commands.ts';
import { projectShowCommand } from './manage-commands.ts';
import { commandNamed, yesCommand } from './subcommands.ts';

import type { CollectionFlags } from './collection-commands.ts';
import type { YesFlags } from './confirm.ts';
import type { CommentFlags, FramesListFlags, PurgeFlags } from './frame-gallery.ts';
import type { CommandHost } from './host.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { Command } from 'commander';

/** What a marking command may be given: `--author` and the option of its own. */
interface MarkFlags {
  readonly author?: string;
  readonly versionOnly?: boolean;
  readonly project?: string;
}

const AUTHOR = ['--author <a>', 'user or agent:<name>'] as const;
const MODEL = ['--model <id>', 'the model (default: the studio’s)'] as const;

/** Registers `frames list | get | vote | comment | trash | purge | move`: the gallery's marks and its trash, as plain commands. */
function registerFrames(host: CommandHost): void {
  const frames = commandNamed(host.program, 'frames', 'frames of the gallery');
  frames
    .command('list')
    .description('list frames, newest first')
    .option('--project <slug>', 'only this project')
    .option('--vote <v>', 'like, dislike or none')
    .option('--favorite', 'only Favorites')
    .option('--collection <c>', 'only this collection (id or name)')
    .option('--trash', 'the trash instead')
    .option('--query <text>', 'only frames matching this text')
    .option('--limit <n>', 'rows per page (default 30)', wholeNumber(1))
    .option('--cursor <c>', 'the `next` of the last page')
    .action(async (flags: FramesListFlags) => {
      await runOnStudio(host, (ctx) => framesListCommand(ctx, flags));
    });
  frames
    .command('get')
    .description('one frame: file, prompt, settings, marks')
    .argument('<frm>', 'frame id')
    .action(async (id: string) => {
      await runOnStudio(host, (ctx) => framesGetCommand(ctx, id));
    });
  frames
    .command('vote')
    .description('like, dislike or clear (none) frames')
    .argument('<args...>', 'frm_… then like|dislike|none')
    .option(...AUTHOR)
    .action(async (args: string[], flags: { author?: string }) => {
      await runOnStudio(host, (ctx) => framesVoteCommand(ctx, args, flags));
    });
  frames
    .command('comment')
    .description('add a line to a frame’s comment')
    .argument('<frm>', 'frame id')
    .argument('[text]', 'the line')
    .option('--file <path>', 'the line from a file (- is stdin)')
    .option('--replace', 'replace the comment, not add')
    .option(...AUTHOR)
    .action(async (id: string, text: string | undefined, flags: CommentFlags) => {
      const readers = {
        cwd: host.io.cwd,
        distro: host.io.env.WSL_DISTRO_NAME,
        readStdin: host.io.readStdin,
      };
      await runOnStudio(host, (ctx) => framesCommentCommand(ctx, { id, text, readers }, flags));
    });
  markingCommand(host, frames, {
    name: 'trash',
    description: 'move frames to the trash (restore brings back)',
    option: ['--version-only', 'only this version, not its card'],
    run: framesTrashCommand,
  });
  destroys(
    frames
      .command('purge')
      .description('delete trashed frames for good')
      .argument('[ids...]', 'frame ids')
      .option('--all [workspace]', 'the whole trash of a workspace'),
  ).action(async (ids: string[], flags: PurgeFlags, self: Command) => {
    await runOnStudio(host, (ctx) => framesPurgeCommand(ctx, ids, { ...flags, ...wordOf(self) }));
  });
  markingCommand(host, frames, {
    name: 'move',
    description: 'move frames into another project',
    option: ['--project <slug>', 'the project they go to'],
    run: framesMoveCommand,
  });
}

/** A frames command on ids, with one option of its own and `--author`: the gallery's marks that are journaled. */
function markingCommand(
  host: CommandHost,
  frames: Command,
  spec: {
    readonly name: string;
    readonly description: string;
    readonly option: readonly [flags: string, help: string];
    readonly run: (ctx: StudioContext, ids: string[], flags: MarkFlags) => Promise<CliOutcome>;
  },
): void {
  frames
    .command(spec.name)
    .description(spec.description)
    .argument('<ids...>', 'frame ids')
    .option(...spec.option)
    .option(...AUTHOR)
    .action(async (ids: string[], flags: MarkFlags) => {
      await runOnStudio(host, (ctx) => spec.run(ctx, ids, flags));
    });
}

/** Registers `collection delete`, `project rename | pin`, `workspace rename | delete` and `profile delete`. */
function registerLibrary(host: CommandHost): void {
  const { program } = host;
  yesCommand<CollectionFlags & YesFlags>(
    host,
    commandNamed(program, 'collection', 'collections of frames'),
    {
      name: 'delete',
      description: 'delete a collection (its frames stay)',
      argument: ['<collection>', 'id or name'],
      options: (command) => command.option('--workspace <name>', 'the workspace it is in'),
      run: collectionDeleteCommand,
    },
  );
  const project = commandNamed(program, 'project', 'projects');
  project
    .command('rename')
    .description('rename a project (slug and folder stay)')
    .argument('<slug>', 'the project')
    .argument('<name>', 'its new name')
    .action(async (slug: string, name: string) => {
      await runOnStudio(host, (ctx) => projectRenameCommand(ctx, slug, name));
    });
  project
    .command('pin')
    .description('pin a project in the panel')
    .argument('<slug>', 'the project')
    .option('--off', 'unpin it')
    .action(async (slug: string, flags: { off?: boolean }) => {
      await runOnStudio(host, (ctx) => projectPinCommand(ctx, slug, flags));
    });
  project
    .command('show')
    .description('what deleting a project for good would take: its frames, references, saved texts')
    .argument('<slug>', 'the project')
    .action(async (slug: string) => {
      await runOnStudio(host, (ctx) => projectShowCommand(ctx, slug));
    });
  registerWorkspaceAndProfile(host);
}

/** Registers `workspace rename | delete` and `profile delete`. */
function registerWorkspaceAndProfile(host: CommandHost): void {
  const { program } = host;
  const workspace: Command = commandNamed(program, 'workspace', 'workspaces');
  workspace
    .command('rename')
    .description('rename a workspace')
    .argument('<name>', 'the workspace')
    .argument('<new>', 'its new name')
    .action(async (name: string, to: string) => {
      await runOnStudio(host, (ctx) => workspaceRenameCommand(ctx, name, to));
    });
  yesCommand(host, workspace, {
    name: 'delete',
    description: 'delete an empty workspace',
    argument: ['<name>', 'the workspace'],
    run: workspaceDeleteCommand,
  });
  yesCommand<YesFlags & { model?: string }>(
    host,
    commandNamed(program, 'profile', 'quality profiles'),
    {
      name: 'delete',
      description: 'delete a saved profile of a model',
      argument: ['<name>', 'the profile'],
      options: (command) => command.option(...MODEL),
      run: profileDeleteCommand,
    },
  );
}

/** Registers the gallery's plain commands: the marks and the trash of frames, and the deletes of the library. */
export function registerGallery(host: CommandHost): void {
  registerFrames(host);
  registerLibrary(host);
}
