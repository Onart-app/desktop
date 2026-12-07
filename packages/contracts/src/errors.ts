import { z } from 'zod';

import { ProviderFailedDetailsSchema } from './remote-provider.ts';

/**
 * Every `AppError` code; infra converts foreign errors into one of them. Details (untyped
 * records, so documented here): `GPU_BUSY` `details.reason` may be `no-room` with a `Room`; `CONFLICT` `details.reason`
 * may be `in-use` (a part a job or the LLM holds) or one of `SKIP_REFUSAL` (a refused `jobs.skip`). The reasons a generating door refuses at once for (`ENGINE_UNAVAILABLE` or
 * `CONFLICT`) are `DOOR_REFUSAL`.
 */
export const ERROR_CODES = {
  NOT_FOUND: 'NOT_FOUND',
  INVALID_INPUT: 'INVALID_INPUT',
  FORBIDDEN: 'FORBIDDEN',
  UNAUTHORIZED: 'UNAUTHORIZED',
  CONFLICT: 'CONFLICT',
  UNSUPPORTED_BY_MODEL: 'UNSUPPORTED_BY_MODEL',
  GPU_BUSY: 'GPU_BUSY',
  ENGINE_UNAVAILABLE: 'ENGINE_UNAVAILABLE',
  ENGINE_FAILED: 'ENGINE_FAILED',
  /**
   * A call to a remote provider's server failed: `details { provider, reason, message? }` with a reason of
   * `PROVIDER_FAILURE_REASONS`. The call is never repeated by itself: it may have been charged.
   */
  PROVIDER_FAILED: 'PROVIDER_FAILED',
  /**
   * The engine's sources could not be fetched, or what arrived is not what is pinned (the engine install): `details { why:
   * 'supply', supply: 'offline' | 'refused' | 'hash' | 'unpack', source? }`. Nothing was switched; trying again is the way.
   */
  ENGINE_SUPPLY: 'ENGINE_SUPPLY',
  LLM_UNAVAILABLE: 'LLM_UNAVAILABLE',
  LLM_BAD_OUTPUT: 'LLM_BAD_OUTPUT',
  LLM_NO_VISION: 'LLM_NO_VISION',
  CANCELLED: 'CANCELLED',
  /**
   * A call that runs a job needs a model that is not in memory: `details { model?, postprocess?, missing:
   * [{ key, role, name }], hint }`. Only a request whose `ifNotLoaded` is `refuse` gets it; `wait` queues the job instead.
   */
  MODEL_NOT_LOADED: 'MODEL_NOT_LOADED',
  /**
   * The user has put the studio on maintenance: `generate.submit` and `postprocess.run` from an agent's client are
   * refused with `details { message }`, the user's words (`agent.maintenance.message`, maybe empty). Nothing is queued; wait or tell your user.
   */
  MAINTENANCE: 'MAINTENANCE',
  /**
   * An act with no way back (`needsWord` in `access.ts`) came from an agent without the user's word: nothing was done. `details
   * { procedure }`; ask the user and call again with `--yes` (the header `x-onart-confirmed: yes`).
   */
  CONFIRM_NEEDED: 'CONFIRM_NEEDED',
  INTERNAL: 'INTERNAL',
} as const;

/** One `AppError` code. */
export const ErrorCodeSchema = z.enum(ERROR_CODES);
/** One `AppError` code. */
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/**
 * The HTTP status of each code: one table for the server's mapping and the oRPC error map,
 * so REST callers and the typed client see the same thing.
 */
export const ERROR_HTTP_STATUS = {
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  FORBIDDEN: 403,
  UNAUTHORIZED: 401,
  CONFLICT: 409,
  UNSUPPORTED_BY_MODEL: 422,
  GPU_BUSY: 503,
  ENGINE_UNAVAILABLE: 503,
  ENGINE_FAILED: 502,
  PROVIDER_FAILED: 502,
  ENGINE_SUPPLY: 502,
  LLM_UNAVAILABLE: 503,
  LLM_BAD_OUTPUT: 502,
  LLM_NO_VISION: 503,
  CANCELLED: 409,
  MODEL_NOT_LOADED: 409,
  MAINTENANCE: 503,
  CONFIRM_NEEDED: 428,
  INTERNAL: 500,
} as const satisfies Record<ErrorCode, number>;

/** Safe, structured details of an error (field issues, ids); never a raw engine payload. */
export const ErrorDetailsSchema = z.record(z.string(), z.unknown());

/**
 * Why the engine failed. A retry treats `oom` and a sticky `cuda` error differently;
 * `other` is everything else. `not-loaded` is a job that met a part no longer held (`OnartNotLoaded`
 * inside ComfyUI): it goes to `waiting_model`, never `failed`. `stalled` is one step that ran past the stall bound with no
 * word while the engine still listed it (`details.minutes`): the job fails, the engine keeps running.
 */
export const ENGINE_FAILURE_KINDS = ['oom', 'cuda', 'other', 'not-loaded', 'stalled'] as const;

/** The details of an `ENGINE_FAILED` error; other keys are allowed and kept. */
export const EngineFailedDetailsSchema = z.looseObject({
  kind: z.enum(ENGINE_FAILURE_KINDS),
});
/** The details of an `ENGINE_FAILED` error. */
export type EngineFailedDetails = z.infer<typeof EngineFailedDetailsSchema>;

/** The codes whose details are checked, and by which schema. */
const DETAILS_SCHEMA_OF: Partial<Record<ErrorCode, z.ZodType>> = {
  ENGINE_FAILED: EngineFailedDetailsSchema,
  PROVIDER_FAILED: ProviderFailedDetailsSchema,
};

/**
 * The error as it crosses a boundary: a code, one human line, optional safe details. For
 * `ENGINE_FAILED`, details (when present) must say the failure `kind`; for `PROVIDER_FAILED`, the provider and the reason.
 */
export const ErrorPayloadSchema = z
  .object({
    code: ErrorCodeSchema,
    message: z.string().min(1),
    details: ErrorDetailsSchema.optional(),
  })
  .superRefine((payload, ctx) => {
    const detailsSchema = DETAILS_SCHEMA_OF[payload.code];
    if (detailsSchema === undefined || payload.details === undefined) {
      return;
    }
    for (const issue of detailsSchema.safeParse(payload.details).error?.issues ?? []) {
      ctx.addIssue({ code: 'custom', message: issue.message, path: ['details', ...issue.path] });
    }
  });
/** The error as it crosses a boundary. */
export type ErrorPayload = z.infer<typeof ErrorPayloadSchema>;

/**
 * The `details.reason` of a `CANCELLED` that a pause caused: a helper call or a load the paused queue holds back or took off
 * (`onart` exits 5 with it; the work comes back on resume or a press, nothing failed).
 */
export const PAUSED_REASON = 'paused';

/**
 * `onart` exit codes. `wrongNode` is the entry guards' exit below Node 26;
 * 3 stays the `--wait` timeout.
 */
export const EXIT_CODES = {
  ok: 0,
  invalidInput: 1,
  jobFailed: 2,
  waitTimedOut: 3,
  studioUnreachable: 4,
  cancelled: 5,
  /** A call that queues work was sent and nothing came back: the studio may have it. */
  noAnswer: 6,
  /** A `refuse` submit whose model is not in memory: `onart load <model>` loads it. */
  modelNotLoaded: 7,
  /** The user put the studio on maintenance: nothing was queued, `details.message` is the user's. */
  maintenance: 8,
  wrongNode: 10,
} as const;

/** One `onart` exit code. */
export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

/**
 * Codes only `onart` reports, for failures that are not an `AppError` from the studio:
 * nothing answered at the studio URL, a call that queues work (`generate.submit`, `postprocess.run`, `assets.import`) was
 * sent and got no answer (`NO_ANSWER`, exit 6: the work may be queued, never repeat it), a `--wait` ran out
 * of time (exit 3), or the entry guard refused the runtime (the guard writes `WRONG_NODE` itself, since it imports nothing).
 */
export const CLI_ERROR_CODES = {
  STUDIO_UNREACHABLE: 'STUDIO_UNREACHABLE',
  NO_ANSWER: 'NO_ANSWER',
  WAIT_TIMED_OUT: 'WAIT_TIMED_OUT',
  WRONG_NODE: 'WRONG_NODE',
} as const;

/** One code only `onart` reports. */
export type CliErrorCode = (typeof CLI_ERROR_CODES)[keyof typeof CLI_ERROR_CODES];

const APP_ERROR_EXIT = {
  INVALID_INPUT: EXIT_CODES.invalidInput,
  NOT_FOUND: EXIT_CODES.invalidInput,
  FORBIDDEN: EXIT_CODES.invalidInput,
  UNAUTHORIZED: EXIT_CODES.invalidInput,
  CONFLICT: EXIT_CODES.invalidInput,
  UNSUPPORTED_BY_MODEL: EXIT_CODES.invalidInput,
  CANCELLED: EXIT_CODES.cancelled,
  MODEL_NOT_LOADED: EXIT_CODES.modelNotLoaded,
  MAINTENANCE: EXIT_CODES.maintenance,
  CONFIRM_NEEDED: EXIT_CODES.invalidInput,
  GPU_BUSY: EXIT_CODES.jobFailed,
  ENGINE_UNAVAILABLE: EXIT_CODES.jobFailed,
  ENGINE_FAILED: EXIT_CODES.jobFailed,
  PROVIDER_FAILED: EXIT_CODES.jobFailed,
  ENGINE_SUPPLY: EXIT_CODES.jobFailed,
  LLM_UNAVAILABLE: EXIT_CODES.jobFailed,
  LLM_BAD_OUTPUT: EXIT_CODES.jobFailed,
  LLM_NO_VISION: EXIT_CODES.jobFailed,
  INTERNAL: EXIT_CODES.jobFailed,
} as const satisfies Record<ErrorCode, ExitCode>;

/**
 * The `onart` exit code for an `AppError` code: the caller's own mistakes
 * (`INVALID_INPUT`, `NOT_FOUND`, `FORBIDDEN`, `CONFLICT`, `UNSUPPORTED_BY_MODEL`) are 1, a cancel is 5,
 * and what the studio or the engine failed to do is 2.
 */
export const exitCodeForError = (code: ErrorCode): ExitCode => APP_ERROR_EXIT[code];
