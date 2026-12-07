import { AppError, MAX_PICKS_PER_CALL } from '@onart/contracts';

import { toPickFrame } from '../domain/pick-frame.ts';
import { requireProject } from '../../projects/index.ts';

import type { FrameRepository, PickJournal, PickJournalEntry, PickJournalScope } from './ports.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type {
  PickEntry,
  PicksListInput,
  PicksListResult,
  ProjectId,
  ThreadId,
} from '@onart/contracts';

/** The part of the thread repository `picks.list` uses (core's `ThreadRepository` fits). */
export interface ThreadLookup {
  findBySlug(projectId: ProjectId, slug: string): { readonly id: ThreadId } | undefined;
}

/** What `makeListPicks` needs. */
export interface ListPicksDeps {
  frames: FrameRepository;
  journal: PickJournal;
  projects: Pick<ProjectRepository, 'findById'>;
  threads: ThreadLookup;
}

/** Answers `picks.list`. */
export type ListPicks = (input: PicksListInput) => Promise<PicksListResult>;

/** The entries one call returns when `limit` is absent. */
const DEFAULT_LIMIT = MAX_PICKS_PER_CALL;

/** The journal scope of a call: the thread when named, else the project. @throws {AppError} `NOT_FOUND`. */
const scopeOf = (
  { projects, threads }: Pick<ListPicksDeps, 'projects' | 'threads'>,
  input: PicksListInput,
): PickJournalScope => {
  const { projectId } = input;
  requireProject(projects, projectId);
  if (input.thread === undefined) {
    return { projectId };
  }
  const thread = threads.findBySlug(projectId, input.thread);
  if (thread === undefined) {
    throw new AppError('NOT_FOUND', `No thread "${input.thread}" in project ${projectId}`, {
      details: { projectId, thread: input.thread },
    });
  }
  return { threadId: thread.id };
};

/** A journal entry with its frame as it is now. @throws {AppError} `INTERNAL` when the frame is gone. */
const entryWithFrame = (frames: FrameRepository, entry: PickJournalEntry): PickEntry => {
  const frame = frames.findById(entry.frameId);
  if (frame === undefined) {
    throw new AppError('INTERNAL', `Journal entry ${String(entry.seq)} names a missing frame`, {
      details: { seq: entry.seq, frameId: entry.frameId },
    });
  }
  return {
    seq: entry.seq,
    frameId: entry.frameId,
    threadId: entry.threadId,
    action: entry.action,
    author: entry.author,
    at: entry.at,
    ...(entry.comment === undefined ? {} : { comment: entry.comment }),
    frame: toPickFrame(frame),
  };
};

/**
 * Builds `picks.list`: the journal of a project or one thread after `sinceSeq`, each
 * entry with its frame as it is now, and the frames liked, disliked or commented right now. `lastSeq` is
 * the last returned change when more are left, else the newest `seq` of the scope, so a client
 * that stores it never skips and never repeats a change.
 * @throws {AppError} `NOT_FOUND` for an unknown project or thread.
 */
export const makeListPicks =
  (deps: ListPicksDeps): ListPicks =>
  (input) =>
    Promise.try(() => {
      const { frames, journal } = deps;
      const scope = scopeOf(deps, input);
      const limit = input.limit ?? DEFAULT_LIMIT;
      const found = journal.list({ ...scope, sinceSeq: input.sinceSeq ?? 0, limit: limit + 1 });
      const more = found.length > limit;
      const page = found.slice(0, limit);
      return {
        lastSeq: more ? (page.at(-1)?.seq ?? 0) : journal.newestSeq(scope),
        more,
        changes: page.map((entry) => entryWithFrame(frames, entry)),
        current: frames
          .listPicked({ projectId: input.projectId, threadId: scope.threadId })
          .map((frame) => toPickFrame(frame)),
      };
    });
