import {
  AgentAuthorSchema,
  CLI_ERROR_CODES,
  DEFAULT_THREAD_SLUG,
  EXIT_CODES,
  FrameIdSchema,
  PicksListInputSchema,
  PicksListResultSchema,
  ThreadSchema,
  TurnIdSchema,
  TurnsPostInputSchema,
  TurnsPostResultSchema,
} from '@onart/contracts';

import { invalidInput, invalidSchema } from './failure.ts';
import { sleep, watchPicks } from './pick-watcher.ts';
import { findProject, projectSlugOf, slugOf } from './run-command.ts';
import { ask, succeed } from './studio-call.ts';
import { readText } from './text-input.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';
import type { Watcher } from './pick-watcher.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { AgentAuthor, PicksListInput, PicksListResult } from '@onart/contracts';

/** What `onart picks` was given. */
export interface PicksFlags {
  readonly project?: string | undefined;
  readonly thread?: string | undefined;
  /** `--since`: the journal sequence number to read after. */
  readonly since?: number | undefined;
  readonly limit?: number | undefined;
}

/** What `onart wait-picks` was given. */
export interface WaitPicksFlags extends Omit<PicksFlags, 'limit'> {
  /** Seconds to wait for a change. */
  readonly waitTimeout?: number | undefined;
  /** Milliseconds to gather a burst of changes after the first one. */
  readonly settle?: number | undefined;
  /** Whose changes count: `user` (default) or `any`. */
  readonly by?: string | undefined;
}

/** What `onart post` was given. */
export interface PostFlags {
  readonly project?: string | undefined;
  readonly thread?: string | undefined;
  readonly message?: string | undefined;
  /** A path, or `-` for stdin. */
  readonly messageFile?: string | undefined;
  readonly frame?: readonly string[] | undefined;
  readonly about?: string | undefined;
  readonly author?: string | undefined;
}

/** How long `onart wait-picks` waits when `--wait-timeout` is not given. */
export const PICKS_WAIT_SECONDS = 600;
/** How long `onart wait-picks` gathers a burst of changes when `--settle` is not given. */
const DEFAULT_SETTLE_MS = 2000;
/** A `sinceSeq` past any journal: `picks.list` then answers no change and the newest `lastSeq`. */
const PAST_THE_END = Number.MAX_SAFE_INTEGER;

/** The `--project` and `--thread` slugs, or the exit-1 failure for one that is not a slug. */
const scopeOf = (flags: Pick<PicksFlags, 'project' | 'thread'>) => {
  try {
    return {
      project: projectSlugOf(flags.project),
      thread: slugOf(flags.thread, DEFAULT_THREAD_SLUG, 'thread'),
    };
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
};

const readPicks = (ctx: StudioContext, input: PicksListInput): Promise<PicksListResult> =>
  ask(ctx, 'picks.list', PicksListResultSchema, (client, options) =>
    client.picks.list(input, options),
  );

/**
 * `onart picks [--project p] [--thread t] [--since n] [--limit n]`: the pick journal of a thread
 * (default `main`) after `--since` and the frames liked, disliked or commented now, as `picks.list`
 * answers: `{ lastSeq, more, changes[], current[] }`, each frame with its path in both forms.
 * `more: true` means the next call continues from `lastSeq`.
 * @throws {CliAbort} when a studio call fails.
 */
export async function picksCommand(ctx: StudioContext, flags: PicksFlags): Promise<CliOutcome> {
  const scope = scopeOf(flags);
  if ('error' in scope) {
    return scope;
  }
  const project = await findProject(ctx, scope.project);
  const input = PicksListInputSchema.safeParse({
    projectId: project.id,
    thread: scope.thread,
    ...(flags.since === undefined ? {} : { sinceSeq: flags.since }),
    ...(flags.limit === undefined ? {} : { limit: flags.limit }),
  });
  if (!input.success) {
    return invalidSchema('Invalid picks request', input.error.issues);
  }
  const result = await readPicks(ctx, input.data);
  return succeed(
    result,
    `${String(result.changes.length)} change(s)${result.more ? ', more follow' : ''}; ${String(result.current.length)} frame(s) liked, disliked or commented now; lastSeq ${String(result.lastSeq)}`,
  );
}

/**
 * Looks for changes by the wanted side after `cursor`, paging through changes by others. A hit
 * is the `picks.list` answer that holds one; a miss is the cursor moved to the newest `seq` seen,
 * which no wanted change lies behind.
 */
async function scan(
  ctx: StudioContext,
  base: Pick<PicksListInput, 'projectId' | 'thread'>,
  cursor: number,
  by: 'user' | 'any',
): Promise<{ hit: PicksListResult } | { cursor: number }> {
  let since = cursor;
  for (;;) {
    const result = await readPicks(ctx, { ...base, sinceSeq: since });
    if (result.changes.some((change) => by === 'any' || change.author === 'user')) {
      return { hit: result };
    }
    since = result.lastSeq;
    if (!result.more) {
      return { cursor: since };
    }
  }
}

/**
 * `onart wait-picks [--project p] [--thread t] [--since n] [--wait-timeout s] [--settle ms] [--by user|any]`:
 * waits until the user (or anyone, `--by any`) changes a pick in the thread after `--since`
 * (default: now), then prints what `onart picks` prints. It opens the event stream first, so no
 * change slips through; a change already in the journal returns at once; otherwise a
 * `pick.changed` wakes it and `--settle` ms (2000) gather a burst before the read. A
 * `stream.reset` or a reconnect falls back to a read. After `--wait-timeout` seconds (600) it
 * ends with exit 3, `WAIT_TIMED_OUT` and `details.lastSeq`, the `--since` for the next call.
 * @throws {CliAbort} when a studio call fails (exit 4 when the studio went away).
 */
export async function waitPicksCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  flags: WaitPicksFlags,
): Promise<CliOutcome> {
  const scope = scopeOf(flags);
  if ('error' in scope) {
    return scope;
  }
  const by = flags.by ?? 'user';
  if (by !== 'user' && by !== 'any') {
    return invalidInput(`--by "${by}" is neither user nor any`);
  }
  const project = await findProject(ctx, scope.project);
  const base = { projectId: project.id, thread: scope.thread };
  const thread = await ask(ctx, 'threads.ensure', ThreadSchema, (client, options) =>
    client.threads.ensure({ projectId: project.id, slug: scope.thread }, options),
  );
  const watcher = await watchPicks(ctx, by, thread.id, io.pollMs ?? 1000);
  try {
    const cursor =
      flags.since ?? (await readPicks(ctx, { ...base, sinceSeq: PAST_THE_END })).lastSeq;
    return await followPicks(ctx, watcher, {
      by,
      base,
      timeoutMs: (flags.waitTimeout ?? PICKS_WAIT_SECONDS) * 1000,
      settleMs: flags.settle ?? DEFAULT_SETTLE_MS,
      cursor,
      firstLook: flags.since !== undefined,
    });
  } finally {
    watcher.close();
  }
}

/** What `followPicks` waits for. */
interface WaitPlan {
  readonly by: 'user' | 'any';
  readonly base: Pick<PicksListInput, 'projectId' | 'thread'>;
  readonly timeoutMs: number;
  readonly settleMs: number;
  /** The journal number to read after. */
  readonly cursor: number;
  /** Whether to read before the first wait (a `--since` was given). */
  readonly firstLook: boolean;
}

/**
 * The wait loop: read (when `look`), then sleep on the stream until something worth a read
 * happens; a `pick.changed` first lets `settleMs` pass, to gather a burst.
 */
async function followPicks(
  ctx: StudioContext,
  watcher: Watcher,
  plan: WaitPlan,
): Promise<CliOutcome> {
  const deadline = Date.now() + plan.timeoutMs;
  let { cursor } = plan;
  let look = plan.firstLook;
  for (;;) {
    if (look) {
      const found = await scan(ctx, plan.base, cursor, plan.by);
      if ('hit' in found) {
        return succeed(
          found.hit,
          `${String(found.hit.changes.length)} change(s) after seq ${String(cursor)}; lastSeq ${String(found.hit.lastSeq)}`,
        );
      }
      ({ cursor } = found);
    }
    look = false;
    while (!look) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        return timedOut(plan.timeoutMs, cursor);
      }
      const wake = await watcher.wait(remaining);
      if (wake === 'pick') {
        await sleep(Math.min(plan.settleMs, Math.max(0, deadline - Date.now())), ctx.signal);
      }
      look = wake !== 'timeout' && wake !== 'other';
    }
  }
}

const timedOut = (timeoutMs: number, lastSeq: number): CliFailure => ({
  exitCode: EXIT_CODES.waitTimedOut,
  error: {
    code: CLI_ERROR_CODES.WAIT_TIMED_OUT,
    message: `No pick changed in ${String(Math.round(timeoutMs / 1000))} s; call again with --since ${String(lastSeq)}`,
    details: { lastSeq },
  },
});

/** What `onart post` checked without the studio. */
interface PreparedPost {
  readonly slugs: { project: string; thread: string };
  readonly message: string;
  readonly author: AgentAuthor;
  readonly frames: readonly string[];
  readonly about: string | undefined;
}

/** The note's text from `--message` / `--message-file`, or the exit-1 failure. */
async function messageOf(io: CliEnvironment, flags: PostFlags): Promise<string | CliFailure> {
  try {
    const message = await readText(
      { name: 'message', inline: flags.message, file: flags.messageFile },
      { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME, readStdin: io.readStdin },
    );
    return message === undefined || message === ''
      ? invalidInput('A message is required: --message "…" or --message-file <path|->')
      : message;
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
}

/** The exit-1 failure for a `--frame` or `--about` that is not an id, if there is one. */
function idsFailure(frames: readonly string[], about: string | undefined): CliFailure | undefined {
  const bad = frames.find((id) => !FrameIdSchema.safeParse(id).success);
  if (bad !== undefined) {
    return invalidInput(`"${bad}" is not a frame id (frm_ and 10 characters)`);
  }
  return about !== undefined && !TurnIdSchema.safeParse(about).success
    ? invalidInput(`--about "${about}" is not a turn id (trn_ and 10 characters)`)
    : undefined;
}

/** Reads and checks every option of `onart post` that needs no studio call. */
async function preparePost(
  io: CliEnvironment,
  flags: PostFlags,
  fallbackAuthor: string,
): Promise<PreparedPost | CliFailure> {
  const slugs = scopeOf(flags);
  if ('error' in slugs) {
    return slugs;
  }
  const message = await messageOf(io, flags);
  if (typeof message !== 'string') {
    return message;
  }
  const author = AgentAuthorSchema.safeParse(flags.author ?? fallbackAuthor);
  if (!author.success) {
    return invalidInput(`--author "${flags.author ?? ''}" is not an agent: use agent:<name>`);
  }
  const frames = flags.frame ?? [];
  const bad = idsFailure(frames, flags.about);
  if (bad !== undefined) {
    return bad;
  }
  return { slugs, message, author: author.data, frames, about: flags.about };
}

/**
 * `onart post [--project p] [--thread t] (--message text | --message-file path|-) [--frame frm_…]…
 * [--about trn_…] [--author agent:name]`: leaves a note in the gallery (`turns.post`) with the
 * named frames as thumbnails. Prints `{ turnId, threadId, about, frames }`; `about` is the turn the
 * note stands under (`null`: it stands alone), `frames` carry both path forms.
 * @throws {CliAbort} when a studio call fails.
 */
export async function postCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  flags: PostFlags,
): Promise<CliOutcome> {
  const prepared = await preparePost(io, flags, ctx.author);
  if ('error' in prepared) {
    return prepared;
  }
  const project = await findProject(ctx, prepared.slugs.project);
  const input = TurnsPostInputSchema.safeParse({
    projectId: project.id,
    thread: prepared.slugs.thread,
    author: prepared.author,
    message: prepared.message,
    ...(prepared.frames.length === 0 ? {} : { frameIds: prepared.frames }),
    ...(prepared.about === undefined ? {} : { about: prepared.about }),
  });
  if (!input.success) {
    return invalidSchema('Invalid note', input.error.issues);
  }
  const posted = await ask(ctx, 'turns.post', TurnsPostResultSchema, (client, options) =>
    client.turns.post(input.data, options),
  );
  const about = posted.turn.kind === 'note' ? (posted.turn.aboutTurnId ?? null) : null;
  return succeed(
    { turnId: posted.turn.id, threadId: posted.turn.threadId, about, frames: posted.frames },
    about === null
      ? `note ${posted.turn.id} posted on its own`
      : `note ${posted.turn.id} posted under ${about}`,
  );
}
