import { AppError } from '@onart/contracts';

/**
 * A `CONFLICT` with a typed `details.reason` (and any more `details`): the shape the UI words every refusal from.
 * `cause` is the foreign error behind the refusal, when there is one; it is kept for the logs and never crosses a
 * boundary (`AppError.toPayload` leaves it out).
 */
export const conflictRefusal = (
  reason: string,
  message: string,
  details: Record<string, unknown> = {},
  cause?: unknown,
): AppError => new AppError('CONFLICT', message, { details: { reason, ...details }, cause });
