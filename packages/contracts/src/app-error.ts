import type { ErrorCode, ErrorPayload } from './errors.ts';

/** Safe details for the caller and the foreign error behind it (kept for the logs only). */
export interface AppErrorOptions {
  details?: Record<string, unknown>;
  cause?: unknown;
}

/**
 * The studio's one error type: a code, one human line and
 * optional safe details. It lives in `contracts` so every layer (core, infra, adapters, the
 * CLI, the SPA) throws and catches the same class; it is a plain `Error` subclass with no
 * Node API. Infra converts foreign errors into it at the boundary; the server maps the
 * code to an HTTP status in one place. The `cause` never crosses a process boundary — only
 * `toPayload()` does.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.details = options.details;
  }

  /** The error as it crosses a boundary: code, message and details, never the cause. */
  toPayload(): ErrorPayload {
    return this.details === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, details: this.details };
  }
}
