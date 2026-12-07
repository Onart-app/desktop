// The threads module's fakes: in-memory threads and turns.

import { AppError } from '@onart/contracts';

import type { ThreadRepository, TurnRepository } from '../application/ports.ts';
import type { Thread, Turn } from '@onart/contracts';

/** An in-memory `ThreadRepository`; `rows` is what it keeps, in insert order. */
interface MemoryThreads extends ThreadRepository {
  readonly rows: Thread[];
}

/** Builds an empty `MemoryThreads` that refuses a taken slug within a project. */
export const makeMemoryThreads = (): MemoryThreads => {
  const rows: Thread[] = [];
  const findBySlug: ThreadRepository['findBySlug'] = (projectId, slug) =>
    rows.find((row) => row.projectId === projectId && row.slug === slug);
  return {
    rows,
    findById: (id) => rows.find((row) => row.id === id),
    findBySlug,
    insert: (thread) => {
      if (findBySlug(thread.projectId, thread.slug) !== undefined) {
        throw new AppError('CONFLICT', `Thread "${thread.slug}" already exists`);
      }
      rows.push(thread);
    },
  };
};

/** An in-memory `TurnRepository`; `rows` is what it keeps, in insert order. */
interface MemoryTurns extends TurnRepository {
  readonly rows: Turn[];
}

/** Builds an empty `MemoryTurns`. */
export const makeMemoryTurns = (): MemoryTurns => {
  const rows: Turn[] = [];
  return {
    rows,
    insert: (turn) => {
      if (rows.some((row) => row.id === turn.id)) {
        throw new AppError('CONFLICT', `Turn ${turn.id} already exists`);
      }
      rows.push(turn);
    },
    appendJobs: (id, jobIds) => {
      const index = rows.findIndex((row) => row.id === id);
      const turn = rows[index];
      if (turn === undefined || (turn.kind !== 'generate' && turn.kind !== 'postprocess')) {
        throw new AppError('NOT_FOUND', `No turn ${id} with jobs`);
      }
      rows[index] = { ...turn, jobIds: [...turn.jobIds, ...jobIds] };
    },
    findById: (id) => rows.find((row) => row.id === id),
    listByThread: (threadId) => rows.filter((row) => row.threadId === threadId),
    newestGenerateBy: (threadId, author) =>
      rows
        .filter(
          (row): row is Extract<Turn, { kind: 'generate' }> =>
            row.kind === 'generate' && row.threadId === threadId && row.author === author,
        )
        .at(-1),
  };
};
