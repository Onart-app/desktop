import type { LlmHealth, LlmProbe } from '@onart/core';

/** What `makeLlamaProbe` takes; both are for tests. */
export interface LlamaProbeOptions {
  /** Node's `fetch`. */
  fetch?: typeof fetch;
  /** One `/health` call may take this long before it counts as `down`; 2 s. */
  timeoutMs?: number;
}

/** What `/health` says by status; any other status is `down`. */
const BY_STATUS: Readonly<Record<number, LlmHealth>> = { 200: 'ready', 503: 'loading' };

/** The caller's abort and the timeout as one signal. */
const limitOf = (caller: AbortSignal | undefined, timeoutMs: number): AbortSignal => {
  const timeout = AbortSignal.timeout(timeoutMs);
  return caller === undefined ? timeout : AbortSignal.any([caller, timeout]);
};

/**
 * core's `LlmProbe`: `GET http://127.0.0.1:<port>/health` — 200 is `ready`, 503 is `loading` (the
 * model is still being read), anything else, a refused connection, a timeout or the caller's abort is `down`. It
 * never throws and never follows a redirect; the body is not read.
 */
export const makeLlamaProbe = (options: LlamaProbeOptions = {}): LlmProbe => {
  const fetchHealth = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 2000;
  return {
    health: async (port, signal) => {
      try {
        const response = await fetchHealth(`http://127.0.0.1:${String(port)}/health`, {
          redirect: 'manual',
          signal: limitOf(signal, timeoutMs),
        });
        await response.body?.cancel().catch(() => undefined);
        return BY_STATUS[response.status] ?? 'down';
      } catch {
        return 'down';
      }
    },
  };
};
