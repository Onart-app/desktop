import { AppError, ERROR_HTTP_STATUS, RPC_PREFIX } from '@onart/contracts';

import type { Logger } from 'pino';

/** The one human line for an error we did not expect; the detail goes to the log. */
const UNEXPECTED = 'Internal error; the details are in logs/studio.log';

/** Any thrown value as an `AppError`: unknown errors become `INTERNAL`. */
export const toAppError = (error: unknown): AppError =>
  error instanceof AppError ? error : new AppError('INTERNAL', UNEXPECTED, { cause: error });

/**
 * The HTTP answer for an `AppError` outside oRPC (guards, `/health`, 404): its payload as
 * JSON with the status of `ERROR_HTTP_STATUS` — the one code-to-status table.
 */
export const errorResponse = (error: AppError): Response =>
  Response.json(error.toPayload(), { status: ERROR_HTTP_STATUS[error.code] });

/**
 * The refusal of a request before any route runs (a guard): {@link errorResponse}, but on `/rpc` in oRPC's own error form, so its
 * client throws a typed error carrying `details` (`reason`).
 */
export const refusalResponse = (error: AppError, path: string): Response => {
  if (!path.startsWith(`${RPC_PREFIX}/`)) {
    return errorResponse(error);
  }
  const status = ERROR_HTTP_STATUS[error.code];
  return Response.json(
    {
      json: {
        defined: false,
        code: error.code,
        status,
        message: error.message,
        data: error.details,
      },
      meta: [],
    },
    { status },
  );
};

/**
 * Logs an error that reached `onError`: an expected `AppError` below HTTP 500 is a rejected
 * request (`warn`, with its code); anything else is unexpected (`error`, with the stack).
 */
export const logRouteError = (log: Logger, error: unknown): void => {
  if (error instanceof AppError && ERROR_HTTP_STATUS[error.code] < 500) {
    log.warn({ code: error.code }, error.message);
    return;
  }
  log.error({ err: error }, 'unexpected error in a route');
};
