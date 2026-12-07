import { AppError, ERROR_CODES, ERROR_HTTP_STATUS } from '@onart/contracts';
import { ORPCError, ValidationError } from '@orpc/server';

import { toAppError } from '../http/errors.ts';

import type { ErrorCode } from '@onart/contracts';
import type { Logger } from 'pino';

const OUR_CODES: ReadonlySet<string> = new Set(Object.values(ERROR_CODES));

const isOurCode = (code: string): code is ErrorCode => OUR_CODES.has(code);

/**
 * The HTTP status an error answers with: the contract's one table, except a helper call refused because its server is not
 * in memory (`LLM_UNAVAILABLE` with reason `not-loaded`). That is the studio's state refusing a call (like
 * `MODEL_NOT_LOADED`, 409), not a service that is down (503), and the SPA answers it with a toast.
 */
const statusOf = (appError: AppError): number =>
  appError.code === 'LLM_UNAVAILABLE' && appError.details?.reason === 'not-loaded'
    ? ERROR_HTTP_STATUS.MODEL_NOT_LOADED
    : ERROR_HTTP_STATUS[appError.code];

/** oRPC's input-validation failure as `INVALID_INPUT` with each issue's path and message. */
const invalidInput = (cause: unknown): AppError => {
  const issues =
    cause instanceof ValidationError
      ? cause.issues.map((issue) => ({
          path: (issue.path ?? [])
            .map((key) => (typeof key === 'object' ? String(key.key) : String(key)))
            .join('.'),
          message: issue.message,
        }))
      : [];
  return new AppError('INVALID_INPUT', 'The input does not match the contract', {
    details: { issues },
  });
};

/**
 * oRPC's `BodyLimitPlugin` error (a request body over the cap) as the contract's `INVALID_INPUT`
 * with `details: { reason: 'too-large' }`, so a client narrows it like a refused file; undefined for any other
 * error. The plugin raises it while the body is decoded, before the client interceptors run, so the handler's
 * own interceptor calls this.
 */
export const tooLargeBody = (error: unknown): ORPCError<ErrorCode, unknown> | undefined => {
  const tooLarge = (candidate: unknown): boolean =>
    candidate instanceof ORPCError && candidate.code === 'PAYLOAD_TOO_LARGE';
  if (!tooLarge(error) && !(error instanceof Error && tooLarge(error.cause))) {
    return undefined;
  }
  return new ORPCError('INVALID_INPUT', {
    // `defined`: the contract declares this code, so the typed client narrows it (isDefinedError)
    defined: true,
    status: ERROR_HTTP_STATUS.INVALID_INPUT,
    message: 'The upload is too large',
    data: { reason: 'too-large' },
  });
};

/**
 * Every error a procedure throws as the `AppError`-coded `ORPCError` the contract declares,
 * so the typed client narrows on `error.code`: an `AppError` keeps its code, oRPC's input
 * validation becomes `INVALID_INPUT`, anything else becomes `INTERNAL`. Every `INTERNAL` is logged, our own too (a
 * project's rows that would not go, left no line before).
 */
export const toContractError = (error: unknown, log: Logger): ORPCError<ErrorCode, unknown> => {
  if (error instanceof ORPCError && isOurCode(String(error.code))) {
    return error as ORPCError<ErrorCode, unknown>;
  }
  let appError: AppError;
  if (error instanceof ORPCError && error.code === 'BAD_REQUEST') {
    appError = invalidInput(error.cause);
  } else {
    appError = toAppError(error);
    if (!(error instanceof AppError) || appError.code === 'INTERNAL') {
      log.error({ err: error }, 'unexpected error in a procedure');
    }
  }
  return new ORPCError(appError.code, {
    status: statusOf(appError),
    message: appError.message,
    data: appError.details,
  });
};
