/** A refusal as the SPA reads it: the contract's `code` and the typed `data.reason`. */
export interface Refusal {
  code: 'CONFLICT' | 'INVALID_INPUT' | 'NOT_FOUND';
  reason?: string;
  /** The rest of the typed `details` (`project`, `projects`…); a failure midway has these and no `reason`. */
  details?: Record<string, unknown>;
}

/** The error a refused call rejects with: `code` and `data` (`reason` and the other details), like an oRPC error. */
export const refusal = ({ code, reason, details }: Refusal): Error =>
  Object.assign(new Error(`refused: ${code}${reason === undefined ? '' : ` ${reason}`}`), {
    code,
    data: { ...(reason === undefined ? {} : { reason }), ...details },
  });

/** A fake's one-shot refusal: when `holder[key]` holds a reason, the call rejects with it once and clears it; null lets the call through. */
export function refuseOnce<K extends string>(
  holder: Record<K, string | null>,
  key: K,
): Promise<never> | null {
  const reason = holder[key];
  holder[key] = null;
  return reason === null ? null : Promise.reject(refusal({ code: 'CONFLICT', reason }));
}

/**
 * A fake's one-shot partial failure, as a studio that works frame by frame has when a file will not move: when `holder[key]` holds a
 * count, `apply` gets the first that many `ids`, then the call rejects (once; the count is cleared); null lets the call through.
 */
export function failAfterOnce<K extends string>(
  holder: Record<K, number | null>,
  key: K,
  ids: readonly string[],
  apply: (done: string[]) => unknown,
): Promise<never> | null {
  const count = holder[key];
  holder[key] = null;
  if (count === null) {
    return null;
  }
  apply(ids.slice(0, count));
  return Promise.reject(new Error('the file would not move'));
}
