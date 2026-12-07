import {
  AuthorSchema,
  COMMENT_MAX_LENGTH,
  FramesChangedSchema,
  FramesListInputSchema,
  FramesPurgedSchema,
  FrameSchema,
} from '@onart/contracts';
import { z } from 'zod';

import { needsYes } from './confirm.ts';
import {
  invalidInput,
  invalidSchema,
  isFailure,
  notFound,
  parseFrameId,
  parseFrameIds,
} from './failure.ts';
import { findCollection } from './collection-commands.ts';
import { findProject } from './run-command.ts';
import { ask, askChange, succeed } from './studio-call.ts';
import { readText } from './text-input.ts';
import { findWorkspace, studioWorkspaces } from './workspace-commands.ts';

import type { YesFlags } from './confirm.ts';
import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { TextReaders } from './text-input.ts';
import type { Author, Frame, FrameId } from '@onart/contracts';

/** The author a gallery act is journaled for: `--author`, else the studio context's default. */
function authorOf(
  ctx: StudioContext,
  flags: { readonly author?: string | undefined },
): Author | CliFailure {
  const author = AuthorSchema.safeParse(flags.author ?? ctx.author);
  return author.success
    ? author.data
    : invalidInput(`"${flags.author ?? ''}" is not an author: use user or agent:<name>`, {
        author: flags.author,
      });
}

/** The frames a marking command acts on and the author it journals for, or the failure of the first that is wrong. */
function marking(
  ctx: StudioContext,
  ids: readonly string[],
  flags: { readonly author?: string | undefined },
): { ids: FrameId[]; author: Author } | CliFailure {
  const checked = parseFrameIds(ids);
  if (isFailure(checked)) {
    return checked;
  }
  const author = authorOf(ctx, flags);
  return isFailure(author) ? author : { ids: checked, author };
}

/** What `onart frames list` takes. */
export interface FramesListFlags {
  readonly project?: string | undefined;
  /** `like`, `dislike`, `none` (no vote), or a vote filter of the contract (`voted`, `not-dislike`…). */
  readonly vote?: string | undefined;
  readonly favorite?: boolean | undefined;
  /** A collection's id or name. */
  readonly collection?: string | undefined;
  /** The trash instead of the gallery. */
  readonly trash?: boolean | undefined;
  readonly limit?: number | undefined;
  /** A text the frames must match: every word in the prompt, the model, the file name or the seed. */
  readonly query?: string | undefined;
  readonly cursor?: string | undefined;
}

/** A page of `frames.list`. */
const FramesPageSchema = z.object({
  items: z.array(FrameSchema),
  nextCursor: z.string().nullable(),
});

/** How many frames `onart frames list` shows when `--limit` is not given. */
const FRAMES_PAGE = 30;

/** The part of the `frames.list` input the flags give as they are: the vote, Favorites, the trash, the search text and the cursor. */
function listedFlags(flags: FramesListFlags) {
  return {
    ...(flags.vote !== undefined && { vote: flags.vote === 'none' ? 'unvoted' : flags.vote }),
    ...(flags.favorite === true && { favorite: true }),
    ...(flags.trash === true && { trashed: true }),
    ...(flags.query !== undefined && { query: flags.query }),
    ...(flags.cursor !== undefined && { cursor: flags.cursor }),
  };
}

/**
 * `onart frames list [--project --vote --favorite --collection --trash --query --limit --cursor]` (`frames.list`): the gallery newest
 * first, a page of {@link FRAMES_PAGE}; `{ items, nextCursor }`. `--query` keeps the frames every word of which is in the prompt, the model's
 * name, the file name or is the seed, the same match as the window's search. Without `--project` it lists every project the caller may see.
 */
export async function framesListCommand(
  ctx: StudioContext,
  flags: FramesListFlags,
): Promise<CliOutcome> {
  const project = flags.project === undefined ? undefined : await findProject(ctx, flags.project);
  const collection =
    flags.collection === undefined ? undefined : await findCollection(ctx, flags.collection, {});
  const input = FramesListInputSchema.safeParse({
    ...(project && { projectId: project.id }),
    ...(collection && { collection: collection.id }),
    ...listedFlags(flags),
    limit: flags.limit ?? FRAMES_PAGE,
  });
  if (!input.success) {
    return invalidSchema('frames list flags', input.error.issues);
  }
  const page = await ask(ctx, 'frames.list', FramesPageSchema, (client, options) =>
    client.frames.list(input.data, options),
  );
  return succeed(page, `${String(page.items.length)} frame(s)`);
}

/** `onart frames get <frm_…>` (`frames.get`): one frame whole. */
export async function framesGetCommand(ctx: StudioContext, id: string): Promise<CliOutcome<Frame>> {
  const frameId = parseFrameId(id);
  if (isFailure(frameId)) {
    return frameId;
  }
  const frame = await ask(ctx, 'frames.get', FrameSchema, (client, options) =>
    client.frames.get({ id: frameId }, options),
  );
  return succeed(frame, frame.id);
}

/** The words `onart frames vote` ends with, and the vote each puts on the frames. */
const VOTE_WORDS = { like: 'like', dislike: 'dislike', none: null } as const;

/** `onart frames vote <frm_…>… like|dislike|none` (`frames.vote`): the last word is the vote, `none` clears it. */
export async function framesVoteCommand(
  ctx: StudioContext,
  args: readonly string[],
  flags: { readonly author?: string | undefined },
): Promise<CliOutcome> {
  const word = args.at(-1) ?? '';
  if (!Object.hasOwn(VOTE_WORDS, word)) {
    return invalidInput('end with the vote: like, dislike or none', { vote: word });
  }
  const marked = marking(ctx, args.slice(0, -1), flags);
  if (isFailure(marked)) {
    return marked;
  }
  const vote = VOTE_WORDS[word as keyof typeof VOTE_WORDS];
  const changed = await askChange(ctx, 'frames.vote', FramesChangedSchema, (client, options) =>
    client.frames.vote({ ...marked, vote }, options),
  );
  return succeed(changed, `${String(changed.items.length)} frame(s): ${word}`);
}

/** What `onart frames comment` takes besides the frame and the text. */
export interface CommentFlags {
  /** A path in any form, or `-`: the text from there instead of the argument. */
  readonly file?: string | undefined;
  /** Replace the comment instead of adding a line under it. */
  readonly replace?: boolean | undefined;
  readonly author?: string | undefined;
}

/**
 * The comment once `text` is added to `current`: a new line under it, or `text` alone when there is no comment, when `replace` is set
 * or when the comment already ends with that line. The words already there are never dropped but by `replace`.
 */
export function commentWith(
  current: string | null | undefined,
  text: string,
  replace: boolean,
): string {
  const kept = current ?? '';
  if (replace || kept === '') {
    return text;
  }
  return kept.split('\n').at(-1) === text ? kept : `${kept}\n${text}`;
}

/**
 * `onart frames comment <frm_…> <text> [--file <path>] [--replace]` (`frames.comment`): adds the text on a new line under the
 * comment the frame has, so the words of the person who wrote it stay; `--replace` sets the comment to the text. Answers the frame.
 */
export async function framesCommentCommand(
  ctx: StudioContext,
  input: { readonly id: string; readonly text: string | undefined; readonly readers: TextReaders },
  flags: CommentFlags,
): Promise<CliOutcome> {
  const frameId = parseFrameId(input.id);
  if (isFailure(frameId)) {
    return frameId;
  }
  const author = authorOf(ctx, flags);
  if (isFailure(author)) {
    return author;
  }
  let said: string | undefined;
  try {
    said = await readText({ name: 'text', inline: input.text, file: flags.file }, input.readers);
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
  if (said === undefined || said === '') {
    return invalidInput('give the comment as text, or --file <path>');
  }
  const frame = await ask(ctx, 'frames.get', FrameSchema, (client, options) =>
    client.frames.get({ id: frameId }, options),
  );
  const comment = commentWith(frame.comment, said, flags.replace === true);
  if (comment.length > COMMENT_MAX_LENGTH) {
    return invalidInput(
      `the comment would pass ${String(COMMENT_MAX_LENGTH)} characters: shorten the text, or --replace`,
      { length: comment.length },
    );
  }
  const written = await askChange(ctx, 'frames.comment', FrameSchema, (client, options) =>
    client.frames.comment({ id: frameId, comment, author }, options),
  );
  return succeed(written, `comment on ${written.id}`);
}

/** `onart frames trash <frm_…>… [--version-only]` (`frames.trash`): into the trash; `frames restore` brings them back. */
export async function framesTrashCommand(
  ctx: StudioContext,
  ids: readonly string[],
  flags: { readonly versionOnly?: boolean | undefined; readonly author?: string | undefined },
): Promise<CliOutcome> {
  const marked = marking(ctx, ids, flags);
  if (isFailure(marked)) {
    return marked;
  }
  const versionOnly = flags.versionOnly === true ? { versionOnly: true } : {};
  const changed = await askChange(ctx, 'frames.trash', FramesChangedSchema, (client, options) =>
    client.frames.trash({ ...marked, ...versionOnly }, options),
  );
  return succeed(changed, `${String(changed.items.length)} frame(s) in the trash`);
}

/** What `onart frames move` takes. */
export interface MoveFlags {
  readonly project?: string | undefined;
  readonly author?: string | undefined;
}

/** `onart frames move <frm_…>… --project <slug>` (`frames.move`): the frames and their files into another project. */
export async function framesMoveCommand(
  ctx: StudioContext,
  ids: readonly string[],
  flags: MoveFlags,
): Promise<CliOutcome> {
  const marked = marking(ctx, ids, flags);
  if (isFailure(marked)) {
    return marked;
  }
  if (flags.project === undefined) {
    return invalidInput('--project <slug> names where the frames go (`onart project list`)');
  }
  const project = await findProject(ctx, flags.project);
  const changed = await askChange(ctx, 'frames.move', FramesChangedSchema, (client, options) =>
    client.frames.move({ ...marked, projectId: project.id }, options),
  );
  return succeed(changed, `${String(changed.items.length)} frame(s) moved into ${project.slug}`);
}

/** What `onart frames purge` takes. */
export interface PurgeFlags extends YesFlags {
  /** The whole trash of a workspace: its name, or `true` for the first workspace. */
  readonly all?: string | boolean | undefined;
}

/**
 * `onart frames purge <frm_…>… --yes` (`frames.purge`): deletes trashed frames for good, their files too; `--all [workspace]`
 * empties that workspace's trash. It cannot be undone, so it takes the user's `--yes`.
 */
export async function framesPurgeCommand(
  ctx: StudioContext,
  ids: readonly string[],
  flags: PurgeFlags,
): Promise<CliOutcome> {
  const refusal = needsYes(flags, 'Deleting frames for good');
  if (refusal !== undefined) {
    return refusal;
  }
  if (flags.all === undefined) {
    const checked = parseFrameIds(ids);
    if (isFailure(checked)) {
      return checked;
    }
    return purged(await purge(ctx, { ids: checked }));
  }
  if (ids.length > 0) {
    return invalidInput('give frame ids or --all, not both');
  }
  const workspace =
    typeof flags.all === 'string'
      ? await findWorkspace(ctx, flags.all)
      : (await studioWorkspaces(ctx))[0];
  return workspace === undefined
    ? notFound('The studio has no workspace')
    : purged(await purge(ctx, { all: true as const, workspaceId: workspace.id }));
}

const purge = (
  ctx: StudioContext,
  input: Parameters<StudioContext['client']['frames']['purge']>[0],
) =>
  askChange(ctx, 'frames.purge', FramesPurgedSchema, (client, options) =>
    client.frames.purge(input, options),
  );

const purged = (result: z.infer<typeof FramesPurgedSchema>): CliOutcome =>
  succeed(result, `${String(result.purged)} frame(s) deleted for good`);
