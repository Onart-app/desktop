import {
  CLI_ERROR_CODES,
  EXIT_CODES,
  FrameSchema,
  isGeneratedFrame,
  isRecord,
} from '@onart/contracts';

import { scrubbed, withoutDeep } from '../answer-kit.ts';

import type { CliFailure } from '../failure.ts';
import type { CliOutcome } from '../studio-call.ts';
import type { Frame, PathPair, Vote } from '@onart/contracts';
import type { CallToolResult } from '@modelcontextprotocol/server';

/**
 * The most characters a result's JSON may hold. Claude Code truncates a tool's output past 25,000
 * tokens; 48,000 characters stays under that with room for the text block's twin.
 */
export const MAX_RESULT_CHARS = 48_000;

/** The lists a result may carry, longest cut first when it is too big. */
const LIST_KEYS = ['frames', 'jobs', 'loras', 'models', 'changes', 'current', 'items'] as const;

type Json = Record<string, unknown>;

/** What a tool returns for a frame unless `detail: 'full'` asks for the contract's `Frame`. */
export interface ConciseFrame {
  readonly id: string;
  /** The image file's name. */
  readonly name: string;
  readonly projectId: string;
  readonly threadId: string;
  readonly turnId: string;
  readonly parentId: string | null;
  readonly width: number;
  readonly height: number;
  /** The user's vote; absent while the frame has none. */
  readonly vote?: Vote;
  /** In the user's Favorites; absent while it is not. */
  readonly favorite?: true;
  /** A trashed frame whose project was deleted: restore it only with a target project; absent otherwise. */
  readonly projectDeleted?: true;
  /** That deleted project's name, with `projectDeleted`. */
  readonly projectName?: string;
  /** With `projectDeleted`: that project is in the trash, so `projects` action `undelete` brings it back. */
  readonly projectTrashed?: true;
  readonly status: string;
  readonly comment: string | null;
  readonly path: PathPair;
  /** The card whose version the frame is; absent while the frame is its own card. */
  readonly cardId?: string;
  /** `false` on a version the gallery does not show; absent on a card's main. */
  readonly main?: false;
  /** How many rows of this status the card holds, when more than one. */
  readonly versionCount?: number;
  /** Only on a frame the studio generated; an imported one has none of the three. */
  readonly seed?: number;
  readonly model?: string;
  readonly profile?: string;
}

const fileName = (path: string): string => path.split(/[\\/]/).at(-1) ?? path;

/** A frame as an agent needs it: ids, size, the user's vote, Favorites mark and comment, and the image path in both forms. */
export function conciseFrame(frame: Frame): ConciseFrame {
  return {
    id: frame.id,
    name: fileName(frame.files.image.win),
    projectId: frame.projectId,
    threadId: frame.threadId,
    turnId: frame.turnId,
    parentId: frame.parentId,
    width: frame.width,
    height: frame.height,
    status: frame.status,
    comment: frame.comment ?? null,
    path: frame.files.image,
    ...(frame.cardId !== undefined && { cardId: frame.cardId }),
    ...(frame.main === false && { main: false as const }),
    ...(frame.versionCount !== undefined && { versionCount: frame.versionCount }),
    ...(frame.vote !== undefined && { vote: frame.vote }),
    ...(frame.favorite === true && { favorite: true as const }),
    ...(frame.projectDeleted === true && {
      projectDeleted: true as const,
      ...(frame.projectName !== undefined && { projectName: frame.projectName }),
      ...(frame.projectTrashed === true && { projectTrashed: true as const }),
    }),
    ...(isGeneratedFrame(frame) && {
      seed: frame.seed,
      model: frame.model,
      profile: frame.profile,
    }),
  };
}

/** Turns every frame of a `frames` list into its concise form; anything that is not a frame stays. */
function conciseList(value: unknown): unknown {
  if (!Array.isArray(value)) {
    return value;
  }
  return value.map((item: unknown) => {
    const frame = FrameSchema.safeParse(item);
    return frame.success ? conciseFrame(frame.data) : item;
  });
}

/** A failure whose `details.frames` (a failed or cancelled turn's report) are concise frames. */
function conciseFailure(failure: CliFailure): CliFailure {
  const { details } = failure.error;
  if (details === undefined || !('frames' in details)) {
    return failure;
  }
  return {
    ...failure,
    error: { ...failure.error, details: { ...details, frames: conciseList(details.frames) } },
  };
}

/**
 * The outcome of a command that submits a turn, in the shape the generating tools return: a finished
 * wait is `{ status: 'done', turnId, warnings, frames: [concise] }`, a submit that was not waited for
 * `{ status: 'queued', projectId, threadId, turnId, jobIds, cached, warnings }`. A failure keeps its
 * details with concise frames; anything else passes through.
 */
export function shapeTurn(outcome: CliOutcome): CliOutcome {
  if ('error' in outcome) {
    return conciseFailure(outcome);
  }
  const result = outcome.result as Json;
  if (Array.isArray(result.turns)) {
    // a matrix (`expand`): each turn is shaped as a turn of its own and keeps the prompt that tells the combinations apart
    const turns = result.turns.map((turn: Json) => {
      const shaped = shapeTurn({ ...outcome, result: turn });
      return 'error' in shaped ? turn : { prompt: turn.prompt, ...(shaped.result as Json) };
    });
    return { ...outcome, result: { ...result, turns } };
  }
  if ('frames' in result) {
    const { turnId, warnings, frames, projectId, threadId } = result;
    return {
      ...outcome,
      result: {
        status: 'done',
        turnId,
        ...(projectId === undefined ? {} : { projectId }),
        ...(threadId === undefined ? {} : { threadId }),
        warnings,
        frames: conciseList(frames),
      },
    };
  }
  if ('jobIds' in result) {
    return { ...outcome, result: { status: 'queued', ...result } };
  }
  return outcome;
}

/** The hint of exit 1: the switch is off, the studio is busy moving frames, or the call itself is wrong. */
function invalidInputHint({ error }: CliFailure): string {
  if (error.details?.mcpOff === true) {
    return 'The user switched MCP off in Onart (Settings → Agent). Tell them; do not retry. Jobs already queued keep running.';
  }
  return error.code === 'CONFLICT' && /moving|busy/i.test(error.message)
    ? 'The user is moving frames or the studio is busy: wait for the user, then try again.'
    : 'Fix the call (the message names the field or the reason); do not repeat it unchanged.';
}

/** The hint of exit 4: the studio is not running, unless a `--wait` lost it after a turn was made (then the work may be queued). */
const unreachableHint = ({ error }: CliFailure): string =>
  error.details?.turnId === undefined && error.details?.turnIds === undefined
    ? 'The studio is not running: ask the user to start Onart.'
    : 'The work may be queued: call jobs {action: "list", active: true} or jobs {action: "wait", turn}; never submit it again.';

/** The fixed hints, by exit class. */
const FIXED_HINTS: Readonly<Record<number, string>> = {
  [EXIT_CODES.jobFailed]:
    'The studio or a job failed; report it to the user with the turn id; do not loop. details keep the frames that did finish.',
  [EXIT_CODES.noAnswer]:
    'The request was sent and nothing came back, so the work may be queued: call jobs {action: "list", active: true}; never submit it again.',
  [EXIT_CODES.cancelled]: 'Someone cancelled the jobs (the user?); ask before running them again.',
  [EXIT_CODES.maintenance]:
    'The user put the studio on maintenance and nothing was queued: details.message is his words. Tell your user; wait, do not retry in a loop.',
};

/** The hint under a failure, by its exit class. */
export function hintFor(failure: CliFailure): string {
  switch (failure.exitCode) {
    case EXIT_CODES.invalidInput:
      return invalidInputHint(failure);
    case EXIT_CODES.studioUnreachable:
      return unreachableHint(failure);
    default:
      return FIXED_HINTS[failure.exitCode] ?? 'Report it to the user; do not loop.';
  }
}

const failureResult = (failure: CliFailure): Json => ({
  error: {
    code: failure.error.code,
    message: failure.error.message,
    ...(failure.error.details && { details: failure.error.details }),
    exitCode: failure.exitCode,
  },
});

/** The success a wait that ran out stands for: the jobs keep running. */
function timedOut(failure: CliFailure, tool: string): Json {
  const details = failure.error.details ?? {};
  if (tool === 'feed') {
    return {
      status: 'timeout',
      lastSeq: details.lastSeq,
      hint: 'Call again with since = lastSeq.',
    };
  }
  const { turnId, turnIds, jobs, projectId, threadId } = details;
  return {
    status: 'running',
    turnId,
    // a matrix (`expand`) queued these turns; wait for each
    ...(turnIds === undefined ? {} : { turnIds }),
    jobs,
    ...(projectId === undefined ? {} : { projectId }),
    ...(threadId === undefined ? {} : { threadId }),
    hint: 'The jobs keep running: call jobs {action: "wait", turn} to continue. Do not submit the request again.',
  };
}

/** The lists of `value` (and of `error.details`) that may be cut, as containers with their key. */
function cuttable(value: Json): { owner: Json; key: string; length: number }[] {
  const owners = [value];
  const error = value.error;
  if (isRecord(error) && isRecord(error.details)) {
    owners.push(error.details);
  }
  return owners.flatMap((owner) =>
    LIST_KEYS.flatMap((key) => {
      const list = owner[key];
      return Array.isArray(list) ? [{ owner, key, length: list.length }] : [];
    }),
  );
}

/**
 * Keeps `value`'s JSON under `MAX_RESULT_CHARS`: the longest list is cut from its end until it fits,
 * and the result says so (`truncated: true`, `hint`) and loses its `nextCursor` or `next`. A result that fits is returned as it is.
 */
export function capResult(value: Json): Json {
  if (JSON.stringify(value).length <= MAX_RESULT_CHARS) {
    return value;
  }
  const copy = structuredClone(value);
  copy.truncated = true;
  // A cursor past a cut list would skip the cut items: drop it, the caller asks again with a smaller limit.
  delete copy.nextCursor;
  delete copy.next;
  copy.hint = 'The result was cut: call again with a smaller limit (or a model) to see it all.';
  for (;;) {
    const total = JSON.stringify(copy).length;
    if (total <= MAX_RESULT_CHARS) {
      return copy;
    }
    const longest = cuttable(copy)
      .filter((list) => list.length > 0)
      .sort((a, b) => b.length - a.length)[0];
    if (longest === undefined) {
      return copy;
    }
    const keep = Math.floor((longest.length * MAX_RESULT_CHARS * 0.9) / total);
    const list = longest.owner[longest.key] as unknown[];
    longest.owner[longest.key] = list.slice(0, Math.min(keep, longest.length - 1));
  }
}

/** A tool's answer with no place of the PC in it but a picture's file: a project's or a workspace's folder goes, and so does any other. */
const plainOf = (result: Json): Json =>
  scrubbed(withoutDeep(result, ['outputRoot', 'storageRoot']));

/**
 * The one place a command's outcome becomes an MCP result. Success: `structuredContent` and the same
 * JSON as text. A failure is `isError` with `"<CODE>: <message>\nHint: <hint>"` and the error in
 * `structuredContent`, never a protocol error. A wait that ran out (exit 3) is a success; `tool`
 * picks which (`feed` has no turn). Both branches are held under `MAX_RESULT_CHARS`.
 */
export function toToolResult(outcome: CliOutcome, tool: string): CallToolResult {
  if (tool === 'onart') {
    return cliResult(outcome);
  }
  if ('error' in outcome) {
    if (
      outcome.exitCode === EXIT_CODES.waitTimedOut &&
      outcome.error.code === CLI_ERROR_CODES.WAIT_TIMED_OUT
    ) {
      return successResult(timedOut(outcome, tool));
    }
    const concise = conciseFailure(outcome);
    const failure = { ...concise, error: scrubbed(concise.error) };
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `${failure.error.code}: ${failure.error.message}\nHint: ${hintFor(failure)}`,
        },
      ],
      structuredContent: capResult(failureResult(failure)),
    };
  }
  return successResult(plainOf(outcome.result as Json));
}

/**
 * The result of the `onart` tool: the CLI's own answer, nothing added, in `content` only (never doubled in `structuredContent`).
 * Plain text (help, the guide) is sent as it is; JSON is held under {@link MAX_RESULT_CHARS}; a failure is the error object as the
 * CLI prints it (`usage` and `next` included), flagged `isError`.
 */
function cliResult(outcome: CliOutcome): CallToolResult {
  if ('error' in outcome) {
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify({ error: outcome.error }) }],
    };
  }
  const result = outcome.result as Json;
  const keys = Object.keys(result);
  if (keys.length === 1 && keys[0] === 'text' && typeof result.text === 'string') {
    return { content: [{ type: 'text', text: result.text }] };
  }
  return { content: [{ type: 'text', text: JSON.stringify(capResult(result)) }] };
}

function successResult(result: Json): CallToolResult {
  const capped = capResult(result);
  return { content: [{ type: 'text', text: JSON.stringify(capped) }], structuredContent: capped };
}
