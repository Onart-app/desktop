import {
  AuthorKindSchema,
  CollectionNameSchema,
  FrameCropRectSchema,
  FrameIdSchema,
  FRAME_QUERY_MAX,
  FrameSchema,
  FramesCropInputSchema,
  MAX_FRAMES_PER_CALL,
  SlugSchema,
  ThreadIdSchema,
  TurnIdSchema,
  VoteFilterSchema,
} from '@onart/contracts';
import { z } from 'zod';

import { invalidInput } from '../../failure.ts';
import {
  collectionAddCommand,
  collectionFramesCommand,
  collectionListCommand,
  collectionRenameCommand,
  findCollection,
} from '../../collection-commands.ts';
import {
  cropCommand,
  duplicateCommand,
  favoriteCommand,
  mainCommand,
  versionsCommand,
} from '../../frame-commands.ts';
import { framesOrderCommand } from '../../order-commands.ts';
import { findProject } from '../../run-command.ts';
import { ask, succeed } from '../../studio-call.ts';
import { conciseFrame } from '../result.ts';
import { checkFields, placeFields, placeFlags, previewField } from '../schemas.ts';
import { defineTool, onStudio } from '../tool-context.ts';
import { runSheet } from './frames-sheet.ts';

import type { CliOutcome, StudioContext } from '../../studio-call.ts';
import type { FieldRow } from '../schemas.ts';
import type { ToolContext } from '../tool-context.ts';
import type { CollectionId, Frame } from '@onart/contracts';

/** The actions on collections: `onart collection list | add | rename | put | take`. */
const COLLECTION_ACTIONS = [
  'collections',
  'collection_add',
  'collection_rename',
  'collection_put',
  'collection_take',
] as const;
type CollectionAction = (typeof COLLECTION_ACTIONS)[number];

const ACTIONS = [
  'list',
  'get',
  'sheet',
  'favorite',
  'duplicate',
  'crop',
  'order',
  'versions',
  'main',
  ...COLLECTION_ACTIONS,
] as const;

/** The frames a `list` returns when `limit` is not given. */
const DEFAULT_LIMIT = 20;
/** The most frames of one page; with `detail: 'full'` the cap is `FULL_LIMIT`. */
const MAX_LIMIT = 100;
const FULL_LIMIT = 20;

/** The fields each action takes (a field outside its row is refused). */
export const FRAMES_FIELDS: Readonly<Record<(typeof ACTIONS)[number], FieldRow>> = {
  list: {
    optional: [
      'project',
      'thread',
      'turn',
      'vote',
      'favorite',
      'collection',
      'workspace',
      'author',
      'versions',
      'query',
      'limit',
      'cursor',
      'detail',
      'preview',
    ],
  },
  get: { required: ['id'], optional: ['detail', 'preview'] },
  sheet: { optional: ['turn', 'ids', 'out'] },
  favorite: { required: ['ids'], optional: ['off'] },
  duplicate: { required: ['ids'] },
  crop: { required: ['id', 'rect'], optional: ['scale', 'redraw'] },
  order: { required: ['ids'], optional: ['to', 'before', 'after'] },
  versions: { required: ['id'], optional: ['detail'] },
  main: { required: ['id'], optional: ['detail'] },
  collections: { optional: ['workspace'] },
  collection_add: { required: ['name'], optional: ['workspace'] },
  collection_rename: { required: ['collection', 'name'], optional: ['workspace'] },
  collection_put: { required: ['collection', 'ids'], optional: ['workspace'] },
  collection_take: { required: ['collection', 'ids'], optional: ['workspace'] },
};

const FramesInput = z.strictObject({
  action: z
    .enum(ACTIONS)
    .optional()
    .describe(
      "list (default): frames, newest first (a project's own list: in the user's own order, newest first until he moves frames). get: one frame by id. sheet: one PNG contact sheet of a turn (turn: its active frames in request order) or of frames you name (ids: in the order given); answers the picture (and, with out, the file it wrote); Onart keeps no sheet, you store it; not a frame. favorite: put frames in the user's Favorites (his favourites, apart from his like / dislike; no pick), or take them out with off. duplicate: copy frames (ids, at most 500) in their own project, the same picture and parameters, the file name gets _copy, no vote, star, comment, collection or version; each copy stands right after its original in his order; answers the copies; a frame in the trash or on a missing drive is refused and nothing is copied. crop: make a new frame beside the source from a rectangle (id, rect: left, top, width, height in whole pixels from the top left corner of the picture as it is drawn; scale 0.1 to 8 scales the picture under it first; redraw redraws a picture scaled past its own pixels with the model instead of resampling it). A rectangle inside the picture is cut at once with no job and answers { kind: 'frame', frame }: exactly those pixels, the source's parameters and mode crop. A rectangle that passes the picture's edges (left and top may be negative) queues one job of the frame's own model (else the panel's) that draws the margin with the frame's own prompt and settings and a new seed, and answers { kind: 'job', jobId, size, scaled }: the frame lands beside the source when the job is done. The source is never changed; a rectangle with no pixel of the picture, a margin when no model edits an area (no-area-mode) or a frame in the trash is refused. order: put frames of one project at the start (to first) or the end (to last) of the user's own order of its gallery, or right before / after another frame of it (before, after); they keep their order between themselves. A new, imported or moved-in frame is first by itself, a restored one keeps its place. A reorder while you page a list can skip or repeat a frame. versions: the history of the card of a frame (id): every row, oldest first, deleted ones as stubs; main false marks a version the gallery does not show. main: make an active version (id) the one the gallery shows, signed by you; the user's card keeps his main, so your call on it is refused (user-card) and the version stays in the history. collections: the user's selections (named selections of frames, not his collections, which are projects; his approved people, objects and styles, kept per workspace) with their counts. collection_add: a new empty collection (name, workspace: the first when absent). collection_rename: a collection (id or name) under a new name. collection_put / collection_take: put frames (ids) in the collection or take them out; a version acts on its card's main; apart from his vote and Favorites; list with collection reads one back.",
    ),
  ids: z
    .array(FrameIdSchema)
    .min(1)
    .max(MAX_FRAMES_PER_CALL)
    .optional()
    .describe(
      'With favorite, duplicate, order, collection_put or collection_take: the frames (frm_…). With sheet: the frames to make the sheet of, in this order (instead of a turn).',
    ),
  out: z
    .string()
    .min(1)
    .optional()
    .describe(
      'With sheet: an absolute path of your own to write the PNG to (its folder must exist, never in Onart’s folders); the picture comes back as an image either way.',
    ),
  ...placeFields('frame (frm_…, of the same project)'),
  off: z.boolean().optional().describe('With favorite: true takes the frames out of Favorites.'),
  favorite: z
    .boolean()
    .optional()
    .describe(
      "With list: true keeps the frames in the user's Favorites, false the ones not in it; all frames when absent.",
    ),
  collection: z
    .string()
    .min(1)
    .optional()
    .describe(
      'With list: only the frames in this collection. With collection_rename, collection_put / collection_take: the collection. Its id (col_…) or its name (any letter case).',
    ),
  name: CollectionNameSchema.optional().describe(
    'With collection_add: the name of the new collection. With collection_rename: its new name.',
  ),
  workspace: z
    .string()
    .min(1)
    .optional()
    .describe(
      'With collections, collection_add, collection_rename, collection_put, collection_take or list with collection: the workspace (its name) the collection is in; without it every workspace is read, the first one gets a new collection.',
    ),
  id: FrameIdSchema.optional().describe(
    'With get: the frame id (frm_…). With versions: any frame of the card. With main: the version to show. With crop: the frame to cut.',
  ),
  rect: FrameCropRectSchema.optional().describe(
    'With crop: the new frame’s rectangle, in whole pixels from the top left corner of the picture (after scale); left and top may be negative and the rectangle may pass the right and bottom edges: the margin is drawn by a model.',
  ),
  scale: FramesCropInputSchema.shape.scale.describe('With crop: the picture’s scale, 0.1 to 8.'),
  redraw: FramesCropInputSchema.shape.redraw.describe('With crop: redraw a scaled-up picture.'),
  project: SlugSchema.optional().describe('With list: only this project (slug); all when absent.'),
  thread: ThreadIdSchema.optional().describe(
    'With list: only this thread (a thr_ id, as a frame reports it).',
  ),
  turn: TurnIdSchema.optional().describe(
    'With list: only the frames of this turn (trn_…). With sheet: the turn to make the sheet of (or ids).',
  ),
  versions: z
    .enum(['main', 'all'])
    .optional()
    .describe(
      'With list: main (default) lists one frame per card, the one the gallery shows; all lists every version too. With a turn the default is all.',
    ),
  vote: VoteFilterSchema.optional().describe(
    "With list: the frames of a set of his three buckets (no vote, liked, disliked): unvoted keeps the frames he has not judged, like the liked, dislike the disliked, not-dislike the unjudged and liked, not-like the unjudged and disliked, voted the liked and disliked (his gallery's vote filter); all frames when absent.",
  ),
  author: AuthorKindSchema.optional().describe(
    "With list: user keeps the user's own frames, agent the agents'.",
  ),
  query: z
    .string()
    .max(FRAME_QUERY_MAX)
    .optional()
    .describe(
      "With list: only the frames where every word of the text is a part of the prompt, the model's name or id, the file name (or an import's name), any letter case, or is the seed (the whole number); the user's gallery search matches the same way.",
    ),
  limit: z
    .int()
    .min(1)
    .max(MAX_LIMIT)
    .optional()
    .describe(
      `With list: the most frames (default ${String(DEFAULT_LIMIT)}, at most ${String(MAX_LIMIT)}; ${String(FULL_LIMIT)} with detail full).`,
    ),
  cursor: z.string().min(1).optional().describe('With list: the nextCursor of the previous page.'),
  detail: z
    .enum(['concise', 'full'])
    .optional()
    .describe('concise (default): ids, size, vote, comment, paths. full: the whole frame record.'),
  preview: previewField(),
});

const shape = (frame: Frame, detail: 'concise' | 'full'): unknown =>
  detail === 'full' ? frame : conciseFrame(frame);

/** The `frames.list` request a `list` action asks: the filters given, the project and the collection already resolved to ids. */
function listRequest(
  input: z.infer<typeof FramesInput>,
  projectId: Frame['projectId'] | undefined,
  collection: CollectionId | undefined,
) {
  return {
    ...(collection && { collection }),
    ...(projectId && { projectId }),
    ...(input.thread && { threadId: input.thread }),
    ...(input.turn && { turnId: input.turn }),
    ...(input.vote !== undefined && { vote: input.vote }),
    ...(input.favorite !== undefined && { favorite: input.favorite }),
    ...(input.author && { author: input.author }),
    ...(input.versions && { versions: input.versions }),
    ...(input.query && { query: input.query }),
    ...(input.cursor && { cursor: input.cursor }),
    limit: input.limit ?? DEFAULT_LIMIT,
  };
}

async function listFrames(
  ctx: StudioContext,
  input: z.infer<typeof FramesInput>,
  detail: 'concise' | 'full',
): Promise<CliOutcome> {
  const project = input.project === undefined ? undefined : await findProject(ctx, input.project);
  const collection =
    input.collection === undefined
      ? undefined
      : await findCollection(ctx, input.collection, { workspace: input.workspace });
  const request = listRequest(input, project?.id, collection?.id);
  const page = await ask(
    ctx,
    'frames.list',
    z.object({ items: z.array(FrameSchema), nextCursor: z.string().nullable() }),
    (client, options) => client.frames.list(request, options),
  );
  return succeed(
    { frames: page.items.map((frame) => shape(frame, detail)), nextCursor: page.nextCursor },
    `${String(page.items.length)} frame(s)`,
  );
}

/** `versions` and `main`: the commands' frames shown as the tool shows frames, concise unless `detail: full`. */
async function runCard(
  action: 'versions' | 'main',
  id: Frame['id'],
  tool: ToolContext,
  detail: 'concise' | 'full',
): Promise<CliOutcome> {
  return onStudio(tool, async (ctx) => {
    if (action === 'main') {
      const outcome = await mainCommand(ctx, id, { author: tool.author });
      return 'error' in outcome
        ? outcome
        : succeed(shape(outcome.result, detail) as object, outcome.note);
    }
    const outcome = await versionsCommand(ctx, id);
    return 'error' in outcome
      ? outcome
      : succeed(
          {
            cardId: outcome.result.cardId,
            frames: outcome.result.items.map((frame) => shape(frame, detail)),
          },
          outcome.note,
        );
  });
}

type FramesInputValue = z.infer<typeof FramesInput>;
type CollectionRun = (
  input: FramesInputValue,
  tool: ToolContext,
) => Promise<CliOutcome> | CliOutcome;

const needs = (action: CollectionAction, field: 'name' | 'collection' | 'ids'): CliOutcome =>
  invalidInput(`frames ${action} needs "${field}"`, { field });

/** `collection_put` and `collection_take`: frames into or out of a collection. */
const collectionFrames =
  (action: 'collection_put' | 'collection_take'): CollectionRun =>
  ({ collection, ids, workspace }, tool) => {
    if (collection === undefined || ids === undefined) {
      return needs(action, collection === undefined ? 'collection' : 'ids');
    }
    const change = action === 'collection_put' ? 'put' : 'take';
    return onStudio(tool, (ctx) =>
      collectionFramesCommand(ctx, change, { collection, ids, workspace }),
    );
  };

/** The collection actions, each the MCP twin of a `onart collection` command. */
const COLLECTION_RUNS: Readonly<Record<CollectionAction, CollectionRun>> = {
  collections: ({ workspace }, tool) =>
    onStudio(tool, (ctx) => collectionListCommand(ctx, { workspace })),
  collection_add: ({ name, workspace }, tool) =>
    name === undefined
      ? needs('collection_add', 'name')
      : onStudio(tool, (ctx) => collectionAddCommand(ctx, name, { workspace })),
  collection_rename: ({ collection, name, workspace }, tool) => {
    if (collection === undefined || name === undefined) {
      return needs('collection_rename', collection === undefined ? 'collection' : 'name');
    }
    return onStudio(tool, (ctx) => collectionRenameCommand(ctx, collection, name, { workspace }));
  },
  collection_put: collectionFrames('collection_put'),
  collection_take: collectionFrames('collection_take'),
};

/** `crop`: a rectangle of a frame as a new frame beside it (`onart frames crop`). */
function runCrop(
  input: z.infer<typeof FramesInput>,
  tool: ToolContext,
): Promise<CliOutcome> | CliOutcome {
  const { id, rect, scale, redraw } = input;
  return id === undefined || rect === undefined
    ? invalidInput('frames crop needs "id" and "rect"', { field: id === undefined ? 'id' : 'rect' })
    : onStudio(tool, (ctx) => cropCommand(ctx, id, rect, { scale, redraw }));
}

/** The actions that run by a table: the collection actions and `crop`. */
const OWN_RUNS: Readonly<Record<CollectionAction | 'crop', CollectionRun>> = {
  ...COLLECTION_RUNS,
  crop: runCrop,
};

const isTabled = (action: string): action is CollectionAction | 'crop' => action in OWN_RUNS;

/** The actions that are no list: `sheet` (a turn or frames), `favorite`, `duplicate` and `order` (frames), `versions` and `main` (a frame's card). */
function runOwnAction(
  action: 'favorite' | 'duplicate' | 'order' | 'sheet' | 'versions' | 'main',
  input: z.infer<typeof FramesInput>,
  tool: ToolContext,
): Promise<CliOutcome> | CliOutcome {
  const { ids, id } = input;
  if (action === 'versions' || action === 'main') {
    if (id === undefined) {
      return invalidInput(`frames ${action} needs "id"`, { field: 'id' });
    }
    return runCard(action, id, tool, input.detail ?? 'concise');
  }
  if (action === 'favorite') {
    return ids === undefined
      ? invalidInput('frames favorite needs "ids"', { field: 'ids' })
      : onStudio(tool, (ctx) => favoriteCommand(ctx, ids, { off: input.off }));
  }
  if (action === 'duplicate') {
    return ids === undefined
      ? invalidInput('frames duplicate needs "ids"', { field: 'ids' })
      : onStudio(tool, (ctx) => duplicateCommand(ctx, ids));
  }
  if (action === 'order') {
    return ids === undefined
      ? invalidInput('frames order needs "ids"', { field: 'ids' })
      : onStudio(tool, (ctx) => framesOrderCommand(ctx, ids, placeFlags(input)));
  }
  return runSheet(input, tool);
}

/** `frames list`: a workspace only narrows a collection, so it is refused alone (it would be ignored). */
function runList(
  input: z.infer<typeof FramesInput>,
  tool: ToolContext,
  detail: 'concise' | 'full',
): Promise<CliOutcome> {
  if (input.workspace !== undefined && input.collection === undefined) {
    return Promise.resolve(
      invalidInput('frames list: workspace goes with collection', { field: 'workspace' }),
    );
  }
  return onStudio(tool, (ctx) => listFrames(ctx, input, detail));
}

/** `frames`: `frames.list`, `frames.get`, the `turns.sheet` contact sheet, `onart frames favorite | duplicate | order | versions | main`, `onart collection list | add | rename | put | take`; no thread is ever created. */
export async function runFrames(
  input: z.infer<typeof FramesInput>,
  tool: ToolContext,
): Promise<CliOutcome> {
  const action = input.action ?? 'list';
  const refused = checkFields('frames', action, input, FRAMES_FIELDS);
  if (refused !== undefined) {
    return refused;
  }
  if (isTabled(action)) {
    return OWN_RUNS[action](input, tool);
  }
  if (action !== 'list' && action !== 'get') {
    return runOwnAction(action, input, tool);
  }
  const detail = input.detail ?? 'concise';
  if (detail === 'full' && (input.limit ?? 0) > FULL_LIMIT) {
    return invalidInput(`frames: limit is at most ${String(FULL_LIMIT)} with detail "full"`, {
      field: 'limit',
    });
  }
  if (action === 'list') {
    return runList(input, tool, detail);
  }
  const { id } = input;
  if (id === undefined) {
    return invalidInput('frames get needs "id"', { field: 'id' });
  }
  return onStudio(tool, async (ctx) => {
    const frame = await ask(ctx, 'frames.get', FrameSchema, (client, options) =>
      client.frames.get({ id }, options),
    );
    return succeed(shape(frame, detail) as object, frame.id);
  });
}

/** The `frames` tool. */
export const framesTool = defineTool({
  name: 'frames',
  title: 'Onart frames',
  description:
    "Find and look at frames in the gallery (sheet: one contact-sheet PNG of a whole turn or of frames you name, returned as an image, cheaper than looking at each frame), with the user's votes (like, dislike) and comments. preview: true returns the images (up to 4) to look at. favorite puts frames in his Favorites or takes them out (a mark apart from his vote, no pick); duplicate copies frames beside themselves, with no marks; crop cuts a rectangle of a frame into a new frame beside it; order places frames in his own order of a project's gallery; versions shows the history of a frame's card and main picks the version the gallery shows (an edit or a post-processing of yours may wait in the history of the user's card); collections / collection_add / collection_rename / collection_put / collection_take keep the user's named selections of frames (people, objects, styles) and list reads one back; voting, trashing and moving stay his.",
  input: FramesInput,
  annotations: {
    title: 'Onart frames',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  run: runFrames,
});
