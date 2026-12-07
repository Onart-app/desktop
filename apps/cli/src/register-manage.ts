import { MAX_CALL_BYTES, MAX_IMPORT_BYTES, MAX_IMPORT_FILES } from '@onart/contracts';

import { invalidInput } from './failure.ts';
import { sheetCommand } from './sheet-command.ts';
import { duplicateCommand, favoriteCommand, restoreCommand } from './frame-commands.ts';
import { document } from './help-notes.ts';
import { withPlace } from './register-place.ts';
import {
  framesOrderCommand,
  projectOrderCommand,
  projectTimeOrderCommand,
} from './order-commands.ts';
import { importCommand } from './import-command.ts';
import { registerFrameActs } from './register-frame-acts.ts';
import {
  authorOption,
  collect,
  projectThreadOptions,
  runOnStudio,
  WAIT_STOP_NOTE,
  waitTimeoutOption,
  wholeNumber,
} from './host.ts';
import {
  cancelCommand,
  freeCommand,
  jobsCommand,
  projectAddCommand,
  projectDeleteCommand,
  projectListCommand,
  projectRelocateCommand,
  projectUndeleteCommand,
  queueHoldCommand,
  skipCommand,
  startEngineCommand,
  waitCommand,
} from './manage-commands.ts';

import { registerMore } from './more-command.ts';
import { waitSettings } from './wait.ts';
import { registerWorkspaces } from './register-workspace.ts';

import type { CommandHost } from './host.ts';
import type { ImportFlags } from './import-command.ts';
import type { Command } from 'commander';
import type { OrderPlaceFlags, ProjectOrderFlags } from './order-commands.ts';
import type { FavoriteFlags, RestoreFlags } from './frame-commands.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { JobsFlags, ProjectAddFlags } from './manage-commands.ts';
import type { SheetFlags } from './sheet-command.ts';

/** Registers `onart sheet`: the contact sheet of a turn or of chosen frames. */
function registerSheet(host: CommandHost): void {
  const { program } = host;
  document(
    program
      .command('sheet')
      .description("one PNG contact sheet of a turn's frames, or of the frames you name")
      .argument('<ids...>', 'one turn, trn_..., or frames, frm_...')
      .option('--out <file>', 'the file to write the PNG to (required)')
      .action(async (ids: string[], flags: SheetFlags) => {
        await runOnStudio(host, (ctx) =>
          Promise.resolve(
            flags.out === undefined
              ? invalidInput('sheet needs --out <file>: Onart keeps no sheet, you store it', {
                  field: 'out',
                })
              : sheetCommand(ctx, host.io, ids, flags),
          ),
        );
      }),
    {
      example: 'onart sheet trn_0123456789 --out sheet.png',
      notes: [
        'Writes the PNG to --out (a folder that exists, never one of Onart’s) and prints { path, width, height, frames }: Onart keeps no sheet; look at the file instead of every PNG.',
        'Active frames in request order (a turn) or in the order named; a near-square grid, no labels.',
      ],
    },
  );
}

/** One `onart frames <name> <ids…>` command: its help, its option and what it runs. */
interface FramesCommand {
  readonly name: string;
  readonly description: string;
  readonly notes: readonly string[];
  readonly option?: readonly [flags: string, description: string];
  readonly run: (
    ctx: StudioContext,
    ids: string[],
    flags: FavoriteFlags & RestoreFlags,
  ) => Promise<CliOutcome>;
}

/** The commands on frames by id (`duplicate` takes no option). */
const FRAMES_COMMANDS: readonly FramesCommand[] = [
  {
    name: 'favorite',
    description: 'put frames in Favorites (the user’s favourites), or --off',
    notes: ['It is no pick: `onart picks` does not report it. Answers { items }.'],
    option: ['--off', 'take the frames out of Favorites'],
    run: favoriteCommand,
  },
  {
    name: 'restore',
    description: 'bring trashed frames back, each to the place it left',
    notes: [
      'A frame whose project was deleted (projectDeleted: true) needs --project.',
      'A card in the trash is its main: restoring it brings back its versions; a version alone becomes a card of its own.',
    ],
    option: ['--project <slug>', 'restore into this project'],
    run: restoreCommand,
  },
  {
    name: 'duplicate',
    description: 'copy frames in their own project (same picture and parameters)',
    notes: [
      'The copy’s file name gets _copy and stands after the original; no vote, star, comment or version. At most 500 a call.',
      'A frame in the trash or on a missing drive is refused and nothing is copied.',
    ],
    run: duplicateCommand,
  },
];

/** Registers `onart frames favorite`, `restore`, `duplicate`, `order`, `versions`, `main` and `crop`. */
function registerFrames(host: CommandHost): void {
  const frames = host.program.command('frames').description('gallery frames by id');
  for (const { name, description, notes, option, run } of FRAMES_COMMANDS) {
    const command = frames
      .command(name)
      .description(description)
      .argument('<ids...>', 'frm_... (one or more)');
    if (option !== undefined) {
      command.option(...option);
    }
    command.action(async (ids: string[], flags: FavoriteFlags & RestoreFlags) => {
      await runOnStudio(host, (ctx) => run(ctx, ids, flags));
    });
    document(command, { notes });
  }
  document(
    withPlace(
      frames.command('order').description("put frames of one project in the user's gallery order"),
      'frm_…',
    )
      .argument('<ids...>', 'frm_... (one or more, of one project)')
      .action(async (ids: string[], flags: OrderPlaceFlags) => {
        await runOnStudio(host, (ctx) => framesOrderCommand(ctx, ids, flags));
      }),
    {
      example: 'onart frames order frm_0123456789 --first',
      notes: [
        'The frames keep their order between themselves. A new or imported frame is first by itself.',
      ],
    },
  );
  registerFrameActs(frames, host);
}

/** The note under `pause`: what it holds, what comes back by itself and what needs a press. */
const PAUSE_NOTE =
  'No model is unloaded: onart unload does that. A helper call waits (a CLI call still waiting after 60 s ends exit 5, reason paused); a load stops at its next part, and a part taken off needs onart load again.';

const mebibytes = (bytes: number): string => `${String(bytes / 1024 / 1024)} MiB`;

/** Registers `onart import`: pictures from outside as frames of a project. */
function registerImport(host: CommandHost): void {
  document(
    projectThreadOptions(
      authorOption(
        host.program
          .command('import')
          .description('bring pictures (PNG, JPEG, WebP, TIFF, AVIF, GIF) into a project as frames')
          .argument('<files...>', 'image files, any path form'),
      ),
      'thread (default: main)',
    ).action(async (files: string[], flags: ImportFlags) => {
      await runOnStudio(host, (ctx) => importCommand(ctx, host.io, files, flags));
    }),
    {
      example: 'onart import photo.png --project demo',
      notes: [
        `Answers one item per file: added, existing (same bytes) or refused (format, too-large, unreadable). At most ${String(MAX_IMPORT_FILES)} files or ${mebibytes(MAX_CALL_BYTES)} a call, ${mebibytes(MAX_IMPORT_BYTES)} a file.`,
        'A run that added or found nothing is exit 1. Use an imported frame as --ref or --init of run.',
      ],
    },
  );
}

/** Registers the commands on frames: `onart sheet`, `onart import` and `onart frames`. */
function registerFrameCommands(host: CommandHost): void {
  registerSheet(host);
  registerImport(host);
  registerFrames(host);
}

/** Registers `onart project list | add | delete | undelete | relocate | order | move` and the `workspace` commands. */
function registerProjects(host: CommandHost): void {
  const { program, io } = host;
  const project = program
    .command('project')
    .description('projects (collections): an output folder for frames');
  project
    .command('list')
    .description('every project')
    .action(async () => {
      await runOnStudio(host, projectListCommand);
    });
  document(
    project
      .command('add')
      .description('register a project; run --project <slug> writes there')
      .argument('<slug>', 'lowercase words joined by hyphens')
      .option('--root <path>', 'output folder, not a model folder')
      .option('--name <name>', 'display name (default: the slug)')
      .option('--model <id>', 'default model of the project')
      .option('--workspace <name>', 'workspace (default: the first)')
      .action(async (slug: string, options: Omit<ProjectAddFlags, 'slug'>) => {
        await runOnStudio(host, (ctx) => projectAddCommand(ctx, io, { slug, ...options }));
      }),
    {
      example: 'onart project add demo --name "Demo"',
      notes: [
        "Without --root the folder is made in the workspace's place (onart workspace place).",
      ],
    },
  );
  document(
    project
      .command('relocate')
      .description('point a project at the folder that now holds its files')
      .argument('<slug>', 'the project')
      .argument('<folder>', 'the folder, any path form')
      .action(async (slug: string, folder: string) => {
        await runOnStudio(host, (ctx) => projectRelocateCommand(ctx, io, slug, folder));
      }),
    {
      notes: [
        'Rows and sidecars follow, nothing moves on disk. A folder with none of its files is refused.',
      ],
    },
  );
  projectBySlug(host, project)(
    'delete',
    'send a project to the trash (not for good)',
    projectDeleteCommand,
    [
      'Its frames enter the trash. onart project undelete <id> brings it back; onart frames restore its frames.',
    ],
  );
  document(
    project
      .command('undelete')
      .description('bring back a project that project delete trashed')
      .argument('<id>', 'the project id (prj_…), as project delete printed it')
      .action(async (id: string) => {
        await runOnStudio(host, (ctx) => projectUndeleteCommand(ctx, id));
      }),
    {
      notes: [
        'It returns under its slug (a free one if taken). Its frames stay in the trash until onart frames restore.',
      ],
    },
  );
  registerProjectOrder(host, project);
  registerWorkspaces(host, project);
}

/** Makes the registrar of the commands of one project named by its slug: `run` gets the studio and the slug. */
function projectBySlug(host: CommandHost, project: Command) {
  return (
    name: string,
    description: string,
    run: (ctx: StudioContext, slug: string) => Promise<CliOutcome>,
    notes: readonly string[] = [],
  ): void => {
    document(
      project
        .command(name)
        .description(description)
        .argument('<slug>', 'the project')
        .action(async (slug: string) => {
          await runOnStudio(host, (ctx) => run(ctx, slug));
        }),
      { notes },
    );
  };
}

/** Registers `onart project order` and `time-order`: the project's place in the panel, and the order of its frames. */
function registerProjectOrder(host: CommandHost, project: Command): void {
  document(
    withPlace(
      project.command('order').description("place a project in the panel's order of its workspace"),
      'slug',
    )
      .argument('<slug>', 'the project')
      .option('--pin', 'end up in the pinned block')
      .option('--unpin', 'end up among the other projects')
      .action(async (slug: string, flags: ProjectOrderFlags) => {
        await runOnStudio(host, (ctx) => projectOrderCommand(ctx, slug, flags));
      }),
    {
      notes: ["Inside its section ('Pinned' or the rest); --pin / --unpin changes the section."],
    },
  );
  projectBySlug(host, project)(
    'time-order',
    "give a project's frames the time order back, newest first",
    projectTimeOrderCommand,
    [
      "It replaces the user's own order, so tell them. Answers { was }: the order they stood in.",
      'onart api frames.arrange with { projectId, order: was } puts them back exactly.',
    ],
  );
}

/** Registers `onart skip`: a running frame finished from the steps done so far. */
function registerSkip(host: CommandHost): void {
  document(
    host.program
      .command('skip')
      .description('finish a running frame from the steps done so far')
      .argument('<id>', 'job_...')
      .action(async (id: string) => {
        await runOnStudio(host, (ctx) => skipCommand(ctx, id));
      }),
    {
      example: 'onart skip job_0123456789',
      notes: [
        'The engine stops at the end of the step in flight and the frame is saved from the steps done: a finished frame noted « N of M steps », not a cancelled job. A job that does not run, is not sampling, or stands on its first or last step is refused with a reason.',
      ],
    },
  );
}

/** Registers `jobs`, `wait`, `cancel`, `skip`, `more`, `pause`, `resume` and `free`. */
export function registerManage(host: CommandHost): void {
  const { program, io } = host;

  registerProjects(host);

  document(
    program
      .command('jobs')
      .description('jobs: the 20 newest, active first')
      .argument('[id]', 'one job id')
      .option('--turn <id>', 'only the jobs of this turn')
      .option('--thread <id>', 'only the jobs of this thread (thr_...)')
      .option('--state <state>', 'only this state; repeatable', collect)
      .option('--active', 'only jobs that have not ended')
      .option('--limit <n>', 'this many instead of 20 (up to 500)', wholeNumber(1))
      .action(async (id: string | undefined, options: Omit<JobsFlags, 'id'>) => {
        await runOnStudio(host, (ctx) => jobsCommand(ctx, { id, ...options }));
      }),
    { example: 'onart jobs --active' },
  );

  program
    .command('cancel')
    .description('cancel a job, or every live job of a turn')
    .argument('<id>', 'job_... or trn_...')
    .action(async (id: string) => {
      await runOnStudio(host, (ctx) => cancelCommand(ctx, id));
    });

  registerSkip(host);
  registerMore(host);

  document(
    waitTimeoutOption(
      program
        .command('wait')
        .description('follow a turn to its frames, like run --wait (after exit 3)')
        .argument('<turn>', 'trn_...'),
    ).action(async (turn: string, options: { waitTimeout?: number }) => {
      const settings = waitSettings(options.waitTimeout, io);
      await runOnStudio(host, (ctx) => waitCommand(ctx, turn, settings));
    }),
    { example: 'onart wait trn_0123456789', notes: [WAIT_STOP_NOTE] },
  );

  registerFrameCommands(host);

  for (const action of ['pause', 'resume'] as const) {
    document(
      program
        .command(action)
        .description(
          action === 'pause'
            ? 'stop the running frame, hold helper calls and loads, and hold the queue until resume'
            : 'release a paused queue; held calls and the stopped frame run again',
        )
        .action(async () => {
          await runOnStudio(host, (ctx) => queueHoldCommand(ctx, action));
        }),
      action === 'pause' ? { notes: [PAUSE_NOTE] } : {},
    );
  }

  document(
    program
      .command('free')
      .description('unload the engine models from VRAM')
      .option('--stop', 'stop the engine process instead (the next job starts it)')
      .action(async (options: { stop?: boolean }) => {
        await runOnStudio(host, (ctx) => freeCommand(ctx, options.stop === true));
      }),
    { notes: ['The alias of onart unload --all without the LLM.'] },
  );

  document(
    program
      .command('start-engine')
      .description('start the engine process with no job')
      .action(async () => {
        await runOnStudio(host, startEngineCommand);
      }),
    {
      notes: [
        'It loads no model (onart load does). The way back of free --stop; waits behind a running job.',
      ],
    },
  );
}
