import { errorCode, errorStatus } from '../lib/index.ts';

/**
 * Whether an error is the studio's `NOT_FOUND` (an oRPC error with that code or a 404): the thing asked about is gone (a deleted
 * project's turns). A caller that reads such a thing treats it as empty and quiet — it is not retried and shows no failure.
 */
export function isNotFound(error: unknown): boolean {
  return errorCode(error) === 'NOT_FOUND' || errorStatus(error) === 404;
}
