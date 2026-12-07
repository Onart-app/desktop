import { AppError, DEFAULT_THREAD_SLUG } from '@onart/contracts';

import { toPickFrame } from '../../frames/index.ts';
import { requireProject } from '../../projects/index.ts';

import type { EnsureThread } from './ensure-thread.ts';
import type { NoteTurn, ThreadRepository, TurnRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { FrameRepository } from '../../frames/index.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { Frame, FrameId, TurnId, TurnsPostInput, TurnsPostResult } from '@onart/contracts';

/** What `makePostTurn` needs. */
export interface PostTurnDeps {
  threads: Pick<ThreadRepository, 'findById' | 'findBySlug'>;
  turns: TurnRepository;
  frames: Pick<FrameRepository, 'findById'>;
  projects: Pick<ProjectRepository, 'findById'>;
  ensureThread: EnsureThread;
  ids: IdGen;
  clock: Clock;
  /** Gets `turn.created` for the note. */
  bus: EventBus;
}

/** Answers `turns.post`. */
export type PostTurn = (input: TurnsPostInput) => Promise<TurnsPostResult>;

/** The frames a note names, each once and in the order given; all must be frames of the project. */
const namedFrames = (
  frames: PostTurnDeps['frames'],
  ids: readonly FrameId[],
  projectId: string,
): Frame[] =>
  [...new Set(ids)].map((id) => {
    const frame = frames.findById(id);
    if (frame === undefined) {
      throw new AppError('NOT_FOUND', `No frame ${id}`, { details: { id } });
    }
    if (frame.projectId !== projectId) {
      throw new AppError('INVALID_INPUT', `Frame ${id} belongs to another project`, {
        details: { id },
      });
    }
    return frame;
  });

/** The generation turn a note is about, and the slug of the thread the note goes to. */
interface Aboutness {
  readonly aboutTurnId: TurnId | undefined;
  readonly slug: string;
}

/**
 * The generation turn a note is about (the one named, else the author's newest in the thread,
 * else none) and the thread it goes to: the one named, else the `about` turn's own thread, else `main`.
 */
const aboutOf = (
  { threads, turns }: Pick<PostTurnDeps, 'threads' | 'turns'>,
  input: TurnsPostInput,
): Aboutness => {
  if (input.about === undefined) {
    const slug = input.thread ?? DEFAULT_THREAD_SLUG;
    const thread = threads.findBySlug(input.projectId, slug);
    return { slug, aboutTurnId: thread && turns.newestGenerateBy(thread.id, input.author)?.id };
  }
  const about = turns.findById(input.about);
  if (about === undefined) {
    throw new AppError('NOT_FOUND', `No turn ${input.about}`, { details: { about: input.about } });
  }
  if (about.projectId !== input.projectId || about.kind !== 'generate') {
    throw new AppError(
      'INVALID_INPUT',
      `Turn ${input.about} is not a generation turn of this project`,
      { details: { about: input.about } },
    );
  }
  const slug = threads.findById(about.threadId)?.slug ?? DEFAULT_THREAD_SLUG;
  if (input.thread !== undefined && input.thread !== slug) {
    throw new AppError(
      'INVALID_INPUT',
      `Turn ${input.about} is in thread "${slug}", not "${input.thread}"`,
      { details: { about: input.about, thread: input.thread } },
    );
  }
  return { slug, aboutTurnId: about.id };
};

/**
 * Builds `turns.post`: an agent's note as a `note` turn in the thread (created on
 * first use, `main` when none is named), with the frames it names and the generation turn it is
 * about; `turn.created` is published. Without `about` the note is about the author's newest
 * generation turn in the thread; an author with none there posts a standalone note. A note about a named turn goes to that turn's thread.
 * @throws {AppError} `NOT_FOUND` for an unknown project, frame or `about` turn; `INVALID_INPUT`
 * for a frame or turn of another project, a `thread` that is not the `about` turn's, an `about` that is not a generation turn or a blank
 * message. Nothing is stored (not even the thread) when any check fails.
 */
export const makePostTurn =
  ({ threads, turns, frames, projects, ensureThread, ids, clock, bus }: PostTurnDeps): PostTurn =>
  (input) =>
    Promise.try(async () => {
      const { projectId, author } = input;
      requireProject(projects, projectId);
      const message = input.message.trim();
      if (message === '') {
        throw new AppError('INVALID_INPUT', 'A note needs a message');
      }
      const named = namedFrames(frames, input.frameIds ?? [], projectId);
      const { aboutTurnId, slug } = aboutOf({ threads, turns }, input);
      const thread = await ensureThread({ projectId, slug });
      const turn: NoteTurn = {
        kind: 'note',
        id: ids.next('turn'),
        projectId,
        threadId: thread.id,
        author,
        message,
        createdAt: clock.now().toISOString(),
        ...(named.length === 0 ? {} : { frameIds: named.map((frame) => frame.id) }),
        ...(aboutTurnId === undefined ? {} : { aboutTurnId }),
      };
      turns.insert(turn);
      bus.publish({ type: 'turn.created', data: turn });
      return { turn, frames: named.map((frame) => toPickFrame(frame)) };
    });
