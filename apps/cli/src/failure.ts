import { ORPCError } from '@orpc/client';

import {
  CLI_ERROR_CODES,
  ERROR_CODES,
  EXIT_CODES,
  exitCodeForError,
  FrameIdSchema,
  ID_ALPHABET,
  ID_PREFIXES,
  ID_RANDOM_LENGTH,
  isRecord,
  PRODUCT_NAME,
} from '@onart/contracts';

import type { CliErrorCode, ErrorCode, ExitCode, FrameId } from '@onart/contracts';

/** Every code a `onart` error object can carry. */
type FailureCode = ErrorCode | CliErrorCode;

/** A failed command: the `error` object `onart` prints on stdout and the process exit code. */
export interface CliFailure {
  readonly exitCode: ExitCode;
  readonly error: {
    readonly code: FailureCode;
    readonly message: string;
    readonly details?: Readonly<Record<string, unknown>>;
    /** The usage line of the command, on a refused input (`onart run [options] [prompt]`). Set by `runCli`. */
    readonly usage?: string;
    /** The one command that helps after this failure (`onart up`, `onart project list`). Set by `runCli`. */
    readonly next?: string;
  };
}

/** The failures built from an answer of the studio: it saw that call fail, so its call log already holds the outcome. */
const answered = new WeakSet<CliFailure>();

/**
 * Whether the studio itself answered with this failure (an error of a procedure it handled). Any other failure — a job that
 * failed while `--wait` watched it, an answer outside the contract, a bad option — happened on this side, so the studio's call
 * log may still read «ок» for the call and the command reports it (`reportFailure`).
 */
export const answeredByStudio = (failure: CliFailure): boolean => answered.has(failure);

/** Marks `failure` as one the studio answered with, and returns it. */
function fromStudio(failure: CliFailure): CliFailure {
  answered.add(failure);
  return failure;
}

/**
 * A refusal the studio answered with inside a successful call (an act that started nothing): the failure a
 * command prints, marked as the studio's answer so `reportFailure` does not report it again.
 */
export function studioAnswered(exitCode: ExitCode, error: CliFailure['error']): CliFailure {
  return fromStudio({ exitCode, error });
}

/** A failure caused by the command line itself (exit 1). */
export function invalidInput(
  message: string,
  details?: Readonly<Record<string, unknown>>,
): CliFailure {
  return {
    exitCode: EXIT_CODES.invalidInput,
    error: { code: ERROR_CODES.INVALID_INPUT, message, ...(details && { details }) },
  };
}

/** A schema issue as `safeParse` reports it. */
export interface SchemaIssue {
  readonly path: readonly PropertyKey[];
  readonly message: string;
  /** What kind of fault: `too_small` and `too_big` mean a value outside its range. */
  readonly code?: string;
}

/** Exit 1 for input that failed its contract schema: `<label>: <path>: <message>; …` (a fault with no path is just its message). */
export function invalidSchema(label: string, issues: readonly SchemaIssue[]): CliFailure {
  const lines = issues.map((issue) =>
    issue.path.length === 0
      ? issue.message
      : `${issue.path.map(String).join('.')}: ${issue.message}`,
  );
  return invalidInput(`${label}: ${lines.join('; ')}`, { issues: lines });
}

/** Whether an issue says a value is outside its range (or a rule the schema words by itself, as the reserved ports). */
export const isRangeIssue = (issue: SchemaIssue): boolean =>
  issue.code === 'too_small' || issue.code === 'too_big' || issue.code === 'custom';

/** Exit 1 for a value that is not an id of `what` (`frame`): names the value and the shape (`frm_0123456789`). */
function badId(what: string, prefix: string, value: string): CliFailure {
  const example = `${prefix}_${ID_ALPHABET.slice(0, ID_RANDOM_LENGTH)}`;
  return invalidInput(
    `Invalid ${what} id "${value}": expected ${prefix}_ and ${String(ID_RANDOM_LENGTH)} characters of 0-9 and a-z without i, l, o, u, like ${example}`,
    { [what]: value },
  );
}

/** The frame id `id`, or the failure that names it and the shape of one. */
export function parseFrameId(id: string): FrameId | CliFailure {
  const parsed = FrameIdSchema.safeParse(id);
  return parsed.success ? parsed.data : badId('frame', ID_PREFIXES.frame, id);
}

/** The frame ids `ids` (at least one), or the failure that names the first bad one. */
export function parseFrameIds(ids: readonly string[]): FrameId[] | CliFailure {
  const bad = ids.find((id) => !FrameIdSchema.safeParse(id).success);
  if (ids.length === 0 || bad !== undefined) {
    return bad === undefined
      ? invalidInput('Name at least one frame id (frm_…)')
      : badId('frame', ID_PREFIXES.frame, bad);
  }
  return ids.map((id) => FrameIdSchema.parse(id));
}

/** Whether `value` is a failure a command prints, where a reader (`parseInput`, a path or a place) answers a value or a failure. */
export const isFailure = (value: unknown): value is CliFailure =>
  typeof value === 'object' && value !== null && 'error' in value;

/** The part of a Zod schema `parseInput` uses, so the CLI needs no direct `zod` dependency. */
interface InputSchema<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: readonly SchemaIssue[] } };
}

/**
 * `value` read by a contract input schema: the parsed input, or the exit 1 failure that names what was wrong under `label`.
 * The caller returns it when `isFailure` says so, before any studio call.
 */
export function parseInput<T>(
  schema: InputSchema<T>,
  value: unknown,
  label: string,
): T | CliFailure {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : invalidSchema(label, parsed.error.issues);
}

/** A failure of something the caller named that the studio does not know (exit 1). */
export function notFound(message: string, details?: Readonly<Record<string, unknown>>): CliFailure {
  return {
    exitCode: exitCodeForError(ERROR_CODES.NOT_FOUND),
    error: { code: ERROR_CODES.NOT_FOUND, message, ...(details && { details }) },
  };
}

/** The model cannot take what was asked (exit 1, `UNSUPPORTED_BY_MODEL`), as the studio answers a request its manifest refuses. */
export function unsupportedByModel(
  message: string,
  details?: Readonly<Record<string, unknown>>,
): CliFailure {
  return {
    exitCode: exitCodeForError(ERROR_CODES.UNSUPPORTED_BY_MODEL),
    error: { code: ERROR_CODES.UNSUPPORTED_BY_MODEL, message, ...(details && { details }) },
  };
}

/** A refusal because the thing is the user's (exit 1, `FORBIDDEN`): `onart api` and the MCP tools say so before any call. */
export function forbidden(
  message: string,
  details?: Readonly<Record<string, unknown>>,
): CliFailure {
  return {
    exitCode: exitCodeForError(ERROR_CODES.FORBIDDEN),
    error: { code: ERROR_CODES.FORBIDDEN, message, ...(details && { details }) },
  };
}

/** What a studio call answered outside its contract: `INTERNAL`, exit 2. */
export function unexpectedShape(
  url: string,
  procedure: string,
  issues: readonly unknown[],
): CliFailure {
  return {
    exitCode: EXIT_CODES.jobFailed,
    error: {
      code: ERROR_CODES.INTERNAL,
      message: `The studio at ${url} answered ${procedure} with an unexpected shape`,
      details: { issues },
    },
  };
}

/**
 * Thrown inside a command to end it with `failure`; `withStudio` turns it into the command's
 * outcome. Lets a command with several studio calls read top to bottom.
 */
export class CliAbort extends Error {
  readonly failure: CliFailure;

  constructor(failure: CliFailure) {
    super(failure.error.message);
    this.name = 'CliAbort';
    this.failure = failure;
  }
}

/**
 * Turns whatever a studio call threw into a `CliFailure`: an `AppError` the contract
 * defines keeps its code; any other HTTP answer (outside the contract, or a foreign server
 * on the port) is `INTERNAL`, exit 2; a transport failure — refused connection, timeout,
 * reset — means no studio answered at `url` (exit 4).
 */
export function failureFromCall(error: unknown, url: string): CliFailure {
  if (error instanceof ORPCError) {
    const code: unknown = error.code;
    if (error.defined && isAppErrorCode(code)) {
      const details = isRecord(error.data) ? error.data : undefined;
      return fromStudio({
        exitCode: exitCodeForError(code),
        error: { code, message: error.message, ...(details && { details }) },
      });
    }
    return fromStudio({
      exitCode: EXIT_CODES.jobFailed,
      error: {
        code: ERROR_CODES.INTERNAL,
        message: `Unexpected answer from ${url}: HTTP ${String(error.status)} ${String(code)}`,
        details: { url, status: error.status },
      },
    });
  }
  return {
    exitCode: EXIT_CODES.studioUnreachable,
    error: {
      code: CLI_ERROR_CODES.STUDIO_UNREACHABLE,
      message: `${PRODUCT_NAME} studio is not reachable at ${url} (${describe(error)}); start it with "onart up" or the ${PRODUCT_NAME} shortcut`,
      details: { url },
    },
  };
}

function isAppErrorCode(code: unknown): code is ErrorCode {
  return typeof code === 'string' && Object.hasOwn(ERROR_CODES, code);
}

/** One short reason: the innermost cause's code or message (`ECONNREFUSED`, a timeout). */
function describe(error: unknown): string {
  let current: unknown = error;
  while (current instanceof Error && current.cause !== undefined) {
    current = current.cause;
  }
  if (current instanceof Error) {
    const code = (current as Error & { code?: unknown }).code;
    return typeof code === 'string' ? code : current.message;
  }
  return String(current);
}

/**
 * Like `failureFromCall` for a call that changes the studio (`generate.submit`,
 * `postprocess.run`, `assets.import`). A refused connection means the request never left, so it
 * stays "unreachable" (exit 4). Any other transport failure (timeout, reset) comes after the request may
 * have been received: the studio may have queued the job, so it is its own failure, `NO_ANSWER` (exit 6), whose
 * message says to look before repeating.
 */
export function failureFromChange(error: unknown, url: string, procedure: string): CliFailure {
  const failure = failureFromCall(error, url);
  if (
    failure.error.code !== CLI_ERROR_CODES.STUDIO_UNREACHABLE ||
    describe(error) === 'ECONNREFUSED'
  ) {
    return failure;
  }
  return {
    exitCode: EXIT_CODES.noAnswer,
    error: {
      code: CLI_ERROR_CODES.NO_ANSWER,
      message: `No answer to ${procedure} from ${url} (${describe(error)}); the request may still have been queued: check "onart jobs --active" before running it again`,
      details: { url },
    },
  };
}
