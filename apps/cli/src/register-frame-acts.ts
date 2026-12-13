import {
  areasCommand,
  cropCommand,
  detachCommand,
  mainCommand,
  rectOfFlag,
  versionsCommand,
} from './frame-commands.ts';
import { document } from './help-notes.ts';
import { authorOption, runOnStudio } from './host.ts';

import type { Command } from 'commander';
import type { MainFlags } from './frame-commands.ts';
import type { CommandHost } from './host.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';

/** A `frames` command that takes one frame's id and answers what `run` gives for it. */
const byFrameId = (
  frames: Command,
  host: CommandHost,
  command: {
    readonly name: string;
    readonly description: string;
    readonly argument: string;
    readonly run: (ctx: StudioContext, id: string) => Promise<CliOutcome>;
  },
): Command =>
  frames
    .command(command.name)
    .description(command.description)
    .argument('<id>', command.argument)
    .action(async (id: string) => {
      await runOnStudio(host, (ctx) => command.run(ctx, id));
    });

/** A `frames` act on one version of a card, by its id, with `--as <author>`, its run on the studio and its help notes. */
const cardAct = (
  frames: Command,
  host: CommandHost,
  act: {
    readonly name: string;
    readonly description: string;
    readonly argument: string;
    readonly run: (ctx: StudioContext, id: string, flags: MainFlags) => Promise<CliOutcome>;
    readonly notes: readonly string[];
  },
): void => {
  document(
    authorOption(
      frames.command(act.name).description(act.description).argument('<id>', act.argument),
    ).action(async (id: string, flags: MainFlags) => {
      await runOnStudio(host, (ctx) => act.run(ctx, id, flags));
    }),
    { notes: [...act.notes] },
  );
};

/** Registers `onart frames versions`, `main` and `detach`: the history of a card, the pick of the version the gallery shows, and a version released as an image of its own. */
function registerCards(frames: Command, host: CommandHost): void {
  document(
    byFrameId(frames, host, {
      name: 'versions',
      description: "the history of a frame's card, oldest first",
      argument: 'frm_... (any frame of the card)',
      run: versionsCommand,
    }),
    {
      notes: [
        'Answers { cardId, items }; main: false marks a version the gallery does not show.',
        "An edit made with run --as-version and every pp is a version of its base's card.",
      ],
    },
  );
  cardAct(frames, host, {
    name: 'main',
    description: 'make an active version the one the gallery shows',
    argument: 'frm_... (the version to show)',
    run: mainCommand,
    notes: [
      "The old main's marks (vote, Favorites, comment, place) pass to it.",
      "Refused (CONFLICT, user-card) on a card whose main is the user's.",
    ],
  });
  cardAct(frames, host, {
    name: 'detach',
    description: 'release a version from its card as an image of its own',
    argument: 'frm_... (the version to release)',
    run: detachCommand,
    notes: [
      'Answers the frame as a card of its own, no marks, right after its old card; no file moves, nothing is lost.',
      "A card's main goes with its marks passed to its base (else the newest version) first. A card of one has nothing to release.",
      "Refused (CONFLICT, user-card) on a card that holds a row of the user's.",
    ],
  });
}

/** Registers `onart frames crop <id> --rect left,top,width,height`: a rectangle of a frame as a new frame beside it. */
function registerCrop(frames: Command, host: CommandHost): void {
  document(
    frames
      .command('crop')
      .description('cut, scale or grow a frame into a new frame beside it')
      .argument('<id>', 'frm_... (the frame to crop)')
      .requiredOption('--rect <left,top,width,height>', 'whole pixels; may pass the edges')
      .option('--scale <factor>', 'scale of the picture under it, 0.1 to 8')
      .option('--redraw', 'redraw a scaled-up picture, not resample')
      .action(async (id: string, flags: { rect: string; scale?: string; redraw?: boolean }) => {
        await runOnStudio(host, (ctx) =>
          cropCommand(ctx, id, rectOfFlag(flags.rect), {
            scale: flags.scale === undefined ? undefined : Number(flags.scale),
            redraw: flags.redraw,
          }),
        );
      }),
    {
      example: 'onart frames crop frm_0123456789 --rect -64,0,896,1024',
      notes: [
        'A rectangle inside the picture is cut at once, no job: { kind: frame, frame }, a new PNG of exactly those pixels; the frame keeps the source’s parameters and the source is never changed.',
        'The rectangle is in the pixels of the picture after --scale; a scale below or at its own pixels is a plain resample, also at once.',
        'A rectangle that passes the picture’s edges queues one job and answers { kind: job, jobId, size, scaled }: the frame’s own model (else the panel’s) draws the margin over the picture, with the frame’s own prompt and settings and a new seed. The new frame lands beside the source (its parent) when the job is done; size is the exact size asked, scaled that the model draws it smaller (past its limits).',
        'With --redraw a picture scaled past its own pixels (and no margin) is redrawn by the model at low strength, one job; with a margin the picture is resampled and the margin drawn.',
        'Refused: a rectangle with no pixel of the picture; a margin when no model edits an area (reason no-area-mode); a frame in the trash.',
      ],
    },
  );
}

/** Registers `onart frames areas <id>`: the pictures of the area passes a development studio kept. */
function registerAreas(frames: Command, host: CommandHost): void {
  document(
    byFrameId(frames, host, {
      name: 'areas',
      description: "the area passes' own pictures of a frame (development builds)",
      argument: 'frm_... (the frame the area job made)',
      run: areasCommand,
    }),
    {
      example: 'onart frames areas frm_0123456789',
      notes: [
        'Answers { frameId, jobId, pictures }: a detail area’s crop (what the model is given) and redraw (what it drew), the fix and remove pass’s redraw; each has a path.',
        'Only a development build keeps them, for a week; an installed Onart refuses (dev-only). Look at the paths to see why an area came back unchanged.',
      ],
    },
  );
}

/** Registers the commands that act on one frame by id: `onart frames versions`, `main`, `areas` and `crop`. */
export function registerFrameActs(frames: Command, host: CommandHost): void {
  registerAreas(frames, host);
  registerCrop(frames, host);
  registerCards(frames, host);
}
