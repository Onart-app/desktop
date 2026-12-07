import { DEFAULT_THREAD_SLUG, FrameIdSchema, SlugSchema, TurnIdSchema } from '@onart/contracts';
import { z } from 'zod';

import {
  PICKS_WAIT_SECONDS,
  picksCommand,
  postCommand,
  waitPicksCommand,
} from '../../picks-commands.ts';
import { authorOf } from '../author.ts';
import { checkFields, waitTimeoutField } from '../schemas.ts';
import { defineTool, onStudio } from '../tool-context.ts';

import type { CliOutcome } from '../../studio-call.ts';
import type { FieldRow } from '../schemas.ts';
import type { ToolContext } from '../tool-context.ts';

const ACTIONS = ['picks', 'wait_picks', 'post'] as const;

/** The longest note, in characters. */
const MAX_MESSAGE = 4000;
/** The most frames a note names as thumbnails. */
const MAX_NOTE_FRAMES = 50;

/** The fields each action takes (a field outside its row is refused). */
export const FEED_FIELDS: Readonly<Record<(typeof ACTIONS)[number], FieldRow>> = {
  picks: { required: ['project'], optional: ['thread', 'since', 'limit'] },
  wait_picks: {
    required: ['project'],
    optional: ['thread', 'since', 'wait_timeout_s', 'settle_ms', 'by'],
  },
  post: { required: ['project', 'message'], optional: ['thread', 'frames', 'about', 'author'] },
};

const FeedInput = z.strictObject({
  action: z
    .enum(ACTIONS)
    .optional()
    .describe(
      'picks (default): what the user liked, disliked or commented, and the journal since a number. wait_picks: wait until the user changes a pick. post: leave a note in his gallery.',
    ),
  project: SlugSchema.optional().describe(
    'Project slug (required, no default; projects list names them).',
  ),
  thread: SlugSchema.optional().describe(`Thread slug (default "${DEFAULT_THREAD_SLUG}").`),
  since: z
    .int()
    .nonnegative()
    .optional()
    .describe(
      'The journal number to read after: the lastSeq of your previous call. wait_picks without it waits for changes from now on.',
    ),
  limit: z.int().min(1).max(500).optional().describe('With picks: the most changes to return.'),
  wait_timeout_s: waitTimeoutField(
    PICKS_WAIT_SECONDS,
    'wait_picks still succeeds with status "timeout" and lastSeq: call again with since = lastSeq',
  ),
  settle_ms: z
    .int()
    .min(0)
    .max(60_000)
    .optional()
    .describe('With wait_picks: ms to gather a burst of changes after the first (default 2000).'),
  by: z
    .enum(['user', 'any'])
    .optional()
    .describe('With wait_picks: whose changes count (default user).'),
  message: z
    .string()
    .min(1)
    .max(MAX_MESSAGE)
    .optional()
    .describe(`With post: the note's text, at most ${String(MAX_MESSAGE)} characters.`),
  frames: z
    .array(FrameIdSchema)
    .max(MAX_NOTE_FRAMES)
    .optional()
    .describe('With post: frames the note names, shown as thumbnails.'),
  about: TurnIdSchema.optional().describe('With post: the turn the note answers (trn_…).'),
  author: z
    .string()
    .optional()
    .describe('With post: agent:<your-project>; the default is your project folder.'),
});

/** `feed`: `onart picks`, `onart wait-picks`, `onart post`. */
export async function runFeed(
  input: z.infer<typeof FeedInput>,
  tool: ToolContext,
): Promise<CliOutcome> {
  const action = input.action ?? 'picks';
  const refused = checkFields('feed', action, input, FEED_FIELDS);
  if (refused !== undefined) {
    return refused;
  }
  const scope = { project: input.project, thread: input.thread, since: input.since };
  switch (action) {
    case 'picks':
      return onStudio(tool, (ctx) => picksCommand(ctx, { ...scope, limit: input.limit }));
    case 'wait_picks': {
      tool.progress?.report(
        `waiting for the user's picks${input.since === undefined ? '' : ` since seq ${String(input.since)}`}`,
      );
      return onStudio(tool, (ctx) =>
        waitPicksCommand(ctx, tool.io, {
          ...scope,
          waitTimeout: input.wait_timeout_s ?? PICKS_WAIT_SECONDS,
          settle: input.settle_ms,
          by: input.by,
        }),
      );
    }
    case 'post': {
      const author = authorOf(tool.author, input.author);
      if (typeof author !== 'string') {
        return author;
      }
      return onStudio(tool, (ctx) =>
        postCommand(ctx, tool.io, {
          project: input.project,
          thread: input.thread,
          message: input.message,
          frame: input.frames,
          about: input.about,
          author,
        }),
      );
    }
  }
}

/** The `feed` tool. */
export const feedTool = defineTool({
  name: 'feed',
  title: 'Onart feed',
  description:
    'Read the user\'s picks (votes and comments) on a thread, wait for him to pick, and leave a note in his gallery. wait_picks can run for minutes: when it times out it returns status "timeout" and lastSeq; call again with since = lastSeq. Notes are visible to the user: short, naming the frames.',
  input: FeedInput,
  annotations: {
    title: 'Onart feed',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  run: runFeed,
});
