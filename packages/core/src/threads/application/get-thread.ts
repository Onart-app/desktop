import { AppError } from '@onart/contracts';

import type { ThreadRepository, TurnRepository } from './ports.ts';
import type { Thread, ThreadId, Turn } from '@onart/contracts';

/** What `makeGetThread` needs. */
export interface GetThreadDeps {
  threads: ThreadRepository;
  turns: TurnRepository;
}

/** Answers `threads.get`: the thread and its turns, oldest first (the feed). */
export type GetThread = (input: { id: ThreadId }) => Promise<{ thread: Thread; turns: Turn[] }>;

/**
 * Builds the `threads.get` use case.
 * @throws {AppError} `NOT_FOUND` when no thread has this id.
 */
export const makeGetThread =
  ({ threads, turns }: GetThreadDeps): GetThread =>
  ({ id }) =>
    Promise.try(() => {
      const thread = threads.findById(id);
      if (thread === undefined) {
        throw new AppError('NOT_FOUND', `No thread ${id}`, { details: { id } });
      }
      return { thread, turns: turns.listByThread(id) };
    });
