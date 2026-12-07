import { AppError } from '@onart/contracts';

/** Why a download failed, in `details.reason` of the `AppError`. */
export type DownloadReason =
  'exists' | 'low-disk' | 'http' | 'network' | 'integrity' | 'io' | 'denied' | 'gated';

/** A failure that the next attempt may fix: a dropped connection, an expired signed URL. */
export class Transient extends Error {
  readonly reason: 'network' | 'http';
  readonly status: number | undefined;
  /** How long the server asked to wait (`Retry-After`); the retry sleeps at least this long. */
  readonly retryAfterMs: number | undefined;
  constructor(
    reason: 'network' | 'http',
    message: string,
    options: { status?: number; cause?: unknown; retryAfterMs?: number } = {},
  ) {
    super(message, { cause: options.cause });
    this.reason = reason;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
  }
}

/** The `code` of a Node error (`ENOENT`, `EBUSY`), when it has one. */
export const codeOf = (error: unknown): string | undefined =>
  error instanceof Error && 'code' in error ? String(error.code) : undefined;

/** An `AppError` with the download's `reason` and extra safe details. */
export const failure = (
  code: 'CONFLICT' | 'NOT_FOUND' | 'INTERNAL',
  message: string,
  info: { reason: DownloadReason; cause?: unknown; details?: Record<string, unknown> },
): AppError =>
  new AppError(code, message, {
    details: { reason: info.reason, ...info.details },
    cause: info.cause,
  });

/** The error of a stopped download; the `.part` stays. */
export const cancelled = (): AppError =>
  new AppError('CANCELLED', 'The download was stopped; the partial file is kept', {
    details: { reason: 'cancelled' },
  });

/** An abort signal's reason as an `Error`, for a promise that rejects with it. */
export const abortError = (signal: AbortSignal): Error =>
  signal.reason instanceof Error ? signal.reason : new Error('The operation was aborted');

/** A foreign error's message, for a sentence. */
export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
