import { AppError } from '@onart/contracts';

/** Why a Hugging Face call failed, in `details.reason` of the `AppError` (the contract of core's `HubClient`). */
export type HubReason =
  'offline' | 'rate-limited' | 'http' | 'gated' | 'too-large' | 'format' | 'cancelled';

/** An `AppError` with the hub's `reason` (and extra safe details). */
export const hubFailure = (
  reason: HubReason,
  message: string,
  details: Record<string, unknown> = {},
  cause?: unknown,
): AppError => {
  const code = reason === 'gated' ? 'FORBIDDEN' : reason === 'cancelled' ? 'CANCELLED' : 'INTERNAL';
  return new AppError(code, message, { details: { reason, ...details }, cause });
};
