import {
  AuthorSchema,
  FrameAreasSchema,
  FramesChangedSchema,
  FramesCropInputSchema,
  FramesCropResultSchema,
  FrameSchema,
  FrameVersionsSchema,
} from '@onart/contracts';

import { invalidInput, invalidSchema, isFailure, parseFrameId, parseFrameIds } from './failure.ts';
import { findProject } from './run-command.ts';
import { ask, askChange, succeed } from './studio-call.ts';

import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { Author, Frame, FrameAreas, FramesCropResult, FrameVersions } from '@onart/contracts';

/** What `onart frames favorite` takes besides the ids. */
export interface FavoriteFlags {
  /** `--off`: take the frames out of Favorites instead of putting them in. */
  readonly off?: boolean | undefined;
}

/**
 * `onart frames favorite <frm_…>… [--off]`: puts frames in the user's Favorites, or takes them out with
 * `--off`, apart from their vote (`frames.favorite`). The answer is `{ items }`, the frames as they are now; an unknown id is
 * `NOT_FOUND` (exit 1) and nothing changes then. It is no pick: the journal does not carry it.
 */
export async function favoriteCommand(
  ctx: StudioContext,
  ids: readonly string[],
  flags: FavoriteFlags,
): Promise<CliOutcome> {
  const parsed = parseFrameIds(ids);
  if (isFailure(parsed)) {
    return parsed;
  }
  const favorite = flags.off !== true;
  const changed = await askChange(ctx, 'frames.favorite', FramesChangedSchema, (client, options) =>
    client.frames.favorite({ ids: parsed, favorite }, options),
  );
  return succeed(
    changed,
    `${String(changed.items.length)} frame(s) ${favorite ? 'in' : 'out of'} Favorites`,
  );
}

/** What `onart frames restore` takes besides the ids. */
export interface RestoreFlags {
  /** `--project <slug>`: restore into this project instead of the one each frame came from. */
  readonly project?: string | undefined;
}

/**
 * `onart frames restore <frm_…>… [--project <slug>]`: brings trashed frames back (`frames.restore`), each
 * to the place it left, or into the named project's `main` thread. A frame whose project was deleted (its list entry has
 * `projectDeleted: true`) needs `--project`: without it the studio answers `CONFLICT` `source-gone` (exit 1) and nothing
 * is restored. The answer is `{ changed }`, how many frames came back, as `frames trash` answers (`--full` gives `{ items }`).
 */
export async function restoreCommand(
  ctx: StudioContext,
  ids: readonly string[],
  flags: RestoreFlags,
): Promise<CliOutcome> {
  const parsed = parseFrameIds(ids);
  if (isFailure(parsed)) {
    return parsed;
  }
  const project = flags.project === undefined ? undefined : await findProject(ctx, flags.project);
  const changed = await askChange(ctx, 'frames.restore', FramesChangedSchema, (client, options) =>
    client.frames.restore(
      { ids: parsed, ...(project === undefined ? {} : { projectId: project.id }) },
      options,
    ),
  );
  return succeed(
    changed,
    `${String(changed.items.length)} frame(s) restored${project === undefined ? '' : ` into ${project.slug}`}`,
  );
}

/**
 * `onart frames duplicate <frm_…>…` (`frames.duplicate`): copies frames in their own project, the picture beside the original under
 * `_copy` (`_copy_v2`…) with every parameter, and no vote, star, comment, collection or version; each copy stands right after its
 * original in the user's order. The answer is `{ items }`, the copies in the order given. An unknown id is `NOT_FOUND`, a frame in
 * the trash `INVALID_INPUT`, a frame on a drive that is not there `CONFLICT` (exit 1); nothing is copied then.
 */
export async function duplicateCommand(
  ctx: StudioContext,
  ids: readonly string[],
): Promise<CliOutcome> {
  const parsed = parseFrameIds(ids);
  if (isFailure(parsed)) {
    return parsed;
  }
  const changed = await askChange(ctx, 'frames.duplicate', FramesChangedSchema, (client, options) =>
    client.frames.duplicate({ ids: parsed }, options),
  );
  return succeed(changed, `${String(changed.items.length)} frame(s) copied`);
}

/** The rectangle `--rect left,top,width,height` says, as the numbers it holds (a part that is no number stays `NaN`, which the schema refuses). */
export const rectOfFlag = (
  text: string,
): { left: number; top: number; width: number; height: number } => {
  const [left, top, width, height] = text
    .split(',')
    .map((part) => (part.trim() === '' ? Number.NaN : Number(part)));
  return {
    left: left ?? Number.NaN,
    top: top ?? Number.NaN,
    width: width ?? Number.NaN,
    height: height ?? Number.NaN,
  };
};

/** What `onart frames crop` takes besides the frame and the rectangle. */
export interface CropFlags {
  /** `--scale`: the picture's scale under the rectangle (0.1 to 8; 1 keeps its own pixels). */
  readonly scale?: number | undefined;
  /** `--redraw`: a picture scaled past its own pixels is redrawn by the model instead of resampled. */
  readonly redraw?: boolean | undefined;
}

/**
 * `onart frames crop <frm_…> --rect left,top,width,height [--scale n] [--redraw]` (`frames.crop`): a rectangle of the frame's picture
 * (scaled by `--scale` first), in whole pixels from its top left corner, as a new frame beside it (`mode: crop`, the source's
 * parameters, `parentId` the source). A rectangle inside the picture is cut at once with no job, and answers `{ kind: 'frame', frame }`;
 * one that passes the picture's edges (`left` and `top` may be negative), or a `--redraw` of a picture scaled past its pixels, queues
 * one job of the frame's model and answers `{ kind: 'job', jobId, size, scaled }`: the frame lands when the job is done. The source is
 * never changed. A rectangle with no pixel of the picture, a margin when no model edits an area (`no-area-mode`) or a frame that is not
 * active is `INVALID_INPUT`, an unknown frame `NOT_FOUND` (exit 1); nothing is written then.
 */
export async function cropCommand(
  ctx: StudioContext,
  id: string,
  rect: unknown,
  flags: CropFlags = {},
): Promise<CliOutcome<FramesCropResult>> {
  const parsed = FramesCropInputSchema.safeParse({
    id,
    rect,
    ...(flags.scale === undefined ? {} : { scale: flags.scale }),
    ...(flags.redraw === true ? { redraw: true } : {}),
  });
  if (!parsed.success) {
    return invalidSchema('Invalid crop', parsed.error.issues);
  }
  const made = await askChange(ctx, 'frames.crop', FramesCropResultSchema, (client, options) =>
    client.frames.crop(parsed.data, options),
  );
  return succeed(
    made,
    made.kind === 'frame'
      ? `${made.frame.id}: ${String(made.frame.width)}×${String(made.frame.height)} cut from ${id}`
      : `${made.jobId}: ${String(made.size.width)}×${String(made.size.height)} queued from ${id}${made.scaled ? " (drawn smaller: the model's limits)" : ''}`,
  );
}

/**
 * `onart frames versions <frm_…>`: the history of a frame's card (`frames.versions`), `{ cardId, items }`: every row
 * of the card, oldest first, trashed and purged ones too (the stubs of deleted versions); `main: false` marks a version the
 * gallery does not show. A frame that was never edited is a card of one. An unknown id is `NOT_FOUND` (exit 1).
 */
export async function versionsCommand(
  ctx: StudioContext,
  id: string,
): Promise<CliOutcome<FrameVersions>> {
  const frameId = parseFrameId(id);
  if (isFailure(frameId)) {
    return frameId;
  }
  const history = await ask(ctx, 'frames.versions', FrameVersionsSchema, (client, options) =>
    client.frames.versions({ id: frameId }, options),
  );
  return succeed(history, `${String(history.items.length)} row(s) in card ${history.cardId}`);
}

/**
 * `onart frames areas <frm_…>`: the pictures a development studio kept of the area passes of the run that made the frame
 * (`frames.areas`), `{ frameId, jobId?, pictures }`: each detail area's `crop` (what the model is given) and `redraw` (what it drew),
 * the edit and the remove pass's `redraw`, in the order drawn, each with its `path`. A frame with none answers an empty list; an
 * unknown id is `NOT_FOUND` (exit 1); an installed studio keeps none and refuses (`CONFLICT`, `details.reason: 'dev-only'`).
 */
export async function areasCommand(
  ctx: StudioContext,
  id: string,
): Promise<CliOutcome<FrameAreas>> {
  const frameId = parseFrameId(id);
  if (isFailure(frameId)) {
    return frameId;
  }
  const areas = await ask(ctx, 'frames.areas', FrameAreasSchema, (client, options) =>
    client.frames.areas({ frameId }, options),
  );
  return succeed(areas, `${String(areas.pictures.length)} area picture(s) of ${areas.frameId}`);
}

/** What `onart frames main` takes besides the id. */
export interface MainFlags {
  /** `--author`: `user` or `agent:<name>` (default `agent:cli`). */
  readonly author?: string | undefined;
}

/**
 * `onart frames main <frm_…> [--author a]`: makes an active version the main one of its card (`frames.setMain`), the
 * one the gallery shows; the old main's marks (vote, Favorites, comment, place) pass to it. Answers the frame as it is now. An
 * agent cannot take the main of a card whose main is the user's: `CONFLICT` with `details.reason: 'user-card'` (exit 1), the
 * version stays in the history. A frame that is not active is `INVALID_INPUT`, an unknown one `NOT_FOUND`.
 */
export async function mainCommand(
  ctx: StudioContext,
  id: string,
  flags: MainFlags,
): Promise<CliOutcome<Frame>> {
  const asked = askedFrame(ctx, id, flags);
  if (isFailure(asked)) {
    return asked;
  }
  const main = await askChange(ctx, 'frames.setMain', FrameSchema, (client, options) =>
    client.frames.setMain(asked, options),
  );
  return succeed(main, `${main.id} is the main of its card`);
}

/**
 * `onart frames detach <frm_…> [--author a]`: releases a version from its card (`frames.detach`): it becomes an image of its own,
 * with no mark, right after its old card; nothing is lost. Answers the frame as it is now. A main goes with its marks passed to
 * its base (else the newest version) first. A card of one has nothing to release (`INVALID_INPUT`); an agent cannot release a
 * version of a card that holds a row of the user's: `CONFLICT` with `details.reason: 'user-card'` (exit 1).
 */
export async function detachCommand(
  ctx: StudioContext,
  id: string,
  flags: MainFlags,
): Promise<CliOutcome<Frame>> {
  const asked = askedFrame(ctx, id, flags);
  if (isFailure(asked)) {
    return asked;
  }
  const changed = await askChange(ctx, 'frames.detach', FramesChangedSchema, (client, options) =>
    client.frames.detach(asked, options),
  );
  const [detached] = changed.items;
  if (detached === undefined) {
    return invalidInput('The studio answered no frame', { id });
  }
  return succeed(detached, `${detached.id} is an image of its own`);
}

/** The frame id and the author a command on one card's frame sends (`--author`, else the context's own), or the failure that refuses them. */
function askedFrame(
  ctx: StudioContext,
  id: string,
  flags: MainFlags,
): { id: Frame['id']; author: Author } | CliFailure {
  const frameId = parseFrameId(id);
  if (isFailure(frameId)) {
    return frameId;
  }
  const author = AuthorSchema.safeParse(flags.author ?? ctx.author);
  return author.success
    ? { id: frameId, author: author.data }
    : invalidInput(`"${flags.author ?? ''}" is not an author: use user or agent:<name>`, {
        author: flags.author,
      });
}
