import { requireProject } from '../../projects/index.ts';

import type { EventBus } from '../../events/index.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { ThreadRepository } from './ports.ts';
import type { Thread, ThreadEnsureInput } from '@onart/contracts';

/** What `makeEnsureThread` needs. */
export interface EnsureThreadDeps {
  threads: ThreadRepository;
  projects: Pick<ProjectRepository, 'findById'>;
  ids: IdGen;
  clock: Clock;
  /** Gets `thread.created` when a thread is made (never for an existing one). */
  bus: EventBus;
}

/** Answers `threads.ensure` (and `onart run --thread <slug>` before it submits). */
export type EnsureThread = (input: ThreadEnsureInput) => Promise<Thread>;

/**
 * Builds the `threads.ensure` use case: the project's thread with this slug, created on
 * first use with `thread.created` published; a second call returns the
 * same thread and publishes nothing.
 * @throws {AppError} `NOT_FOUND` when the project does not exist.
 */
export const makeEnsureThread =
  ({ threads, projects, ids, clock, bus }: EnsureThreadDeps): EnsureThread =>
  ({ projectId, slug }) =>
    Promise.try(() => {
      requireProject(projects, projectId);
      const existing = threads.findBySlug(projectId, slug);
      if (existing !== undefined) {
        return existing;
      }
      const thread: Thread = {
        id: ids.next('thread'),
        projectId,
        slug,
        createdAt: clock.now().toISOString(),
      };
      threads.insert(thread);
      bus.publish({ type: 'thread.created', data: thread });
      return thread;
    });
