import { AppError, isUserClient } from '@onart/contracts';
import { ORPCError } from '@orpc/server';

import { firstHiddenId, mapStrings } from '../anonymous-scope.ts';
import { callerIn } from './remote-guard.ts';

import type { AnonymousScope } from '../anonymous-scope.ts';

/**
 * The fields a procedure stores as the caller gave them, by procedure: nothing looks them up, so there is no answer to keep equal;
 * the seal reads a stored session id as an unknown one wherever it is read back.
 */
const STORED_AS_GIVEN: Readonly<Record<string, string>> = { 'draft.set': 'draft' };

/** `input` with every hidden value swapped for its stand-in, but the field the procedure stores as given. */
const swapped = (procedure: string, input: unknown, swap: (text: string) => string): unknown => {
  const kept = STORED_AS_GIVEN[procedure];
  if (kept === undefined || typeof input !== 'object' || input === null) {
    return mapStrings(input, swap);
  }
  const { [kept]: stored, ...rest } = input as Record<string, unknown>;
  return { ...(mapStrings(rest, swap) as Record<string, unknown>), [kept]: stored };
};

/** `error` with the agent's own strings back in place of the stand-ins: an `AppError` or an oRPC error keeps its code. */
const restoredError = (error: unknown, restore: (text: string) => string): unknown => {
  if (error instanceof AppError) {
    const details = mapStrings(error.details, restore) as Record<string, unknown> | undefined;
    return new AppError(error.code, restore(error.message), {
      ...(details === undefined ? {} : { details }),
      cause: error.cause,
    });
  }
  if (error instanceof ORPCError) {
    return new ORPCError(error.code, {
      defined: error.defined,
      status: error.status,
      message: restore(error.message),
      data: mapStrings(error.data, restore),
      cause: error.cause,
    });
  }
  return error;
};

/**
 * Scope guard: for a client that is not the user's (`isUserClient`) the anonymous session does not exist. A
 * call whose input names a project, thread, turn, job, frame, asset or workspace of the session, or a path inside its folder,
 * runs on a value that names nothing (`AnonymousScope.standIn`) in its place, and its answer or refusal carries the agent's own
 * string back, so every door answers as it answers a value that never existed: nothing here knows a door. The lists an agent may
 * call are narrowed in their own handlers (`normalOnly`). Runs as an oRPC client interceptor beside the other guards.
 */
export const scopeGuard =
  (scope: Pick<AnonymousScope, 'hidden' | 'standIn'>) =>
  async <T>(options: {
    context: unknown;
    input: unknown;
    path: readonly string[];
    next: (options?: { input: unknown }) => Promise<T>;
  }): Promise<T> => {
    if (
      isUserClient(callerIn(options.context).client) ||
      firstHiddenId(options.input, scope) === undefined
    ) {
      return options.next();
    }
    const stands = new Map<string, string>();
    const stand = (text: string): string => {
      if (!scope.hidden(text)) {
        return text;
      }
      const made = stands.get(text) ?? scope.standIn(text);
      stands.set(text, made);
      return made;
    };
    const restore = (text: string): string =>
      [...stands].reduce((now, [original, made]) => now.replaceAll(made, original), text);
    const input = swapped(options.path.join('.'), options.input, stand);
    try {
      const done = await options.next({ ...options, input });
      return mapStrings(done, restore) as T;
    } catch (error) {
      throw restoredError(error, restore);
    }
  };
