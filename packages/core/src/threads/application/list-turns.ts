import { DEFAULT_PROFILE_NAME } from '@onart/contracts';
import { requireProject } from '../../projects/index.ts';

import type { ProjectRepository } from '../../projects/index.ts';
import type { GenerateTurn, TurnFeed, TurnFeedImport, TurnFeedNote } from './ports.ts';
import type {
  ImportListItem,
  NoteSummary,
  TurnListEntry,
  TurnListPage,
  TurnSummary,
  TurnsListInput,
} from '@onart/contracts';

/** What `makeListTurns` needs. */
export interface ListTurnsDeps {
  feed: TurnFeed;
  /** Only `findById`: a project that is gone (deleted, or being deleted) is `NOT_FOUND`, not an empty page. */
  projects: Pick<ProjectRepository, 'findById'>;
}

/** Answers `turns.list`: generation turns with their frames, jobs and notes, uploads, and notes about no turn, newest first. */
export type ListTurns = (input: TurnsListInput) => Promise<TurnListPage>;

/** The gallery's view of one generation turn: the request as sent, its job count. */
const summarizeTurn = (turn: GenerateTurn): TurnSummary => {
  const { request } = turn;
  return {
    id: turn.id,
    kind: 'generate',
    author: turn.author,
    createdAt: turn.createdAt,
    prompt: request.prompt,
    ...(request.negative === undefined || request.negative === ''
      ? {}
      : { negative: request.negative }),
    profile: request.profile ?? DEFAULT_PROFILE_NAME,
    model: request.model,
    mode: request.mode,
    ...(request.aspect === undefined ? {} : { aspect: request.aspect }),
    count: turn.jobIds.length,
  };
};

/** The gallery's view of a note: who wrote it, the text and the frames it names. */
const summarizeNote = ({ turn, frames }: TurnFeedNote): NoteSummary => ({
  id: turn.id,
  author: turn.author,
  createdAt: turn.createdAt,
  message: turn.message,
  frames: [...frames],
});

/**
 * The gallery's view of an upload: its author, time and how many of its frames are active. An upload whose
 * frames are all trashed (or gone) is left out, like an empty group: `undefined`.
 */
const summarizeImport = ({ turn, frames }: TurnFeedImport): ImportListItem | undefined => {
  const count = frames.filter((frame) => frame.status === 'active').length;
  return count === 0
    ? undefined
    : {
        kind: 'import',
        upload: {
          id: turn.id,
          kind: 'import',
          author: turn.author,
          createdAt: turn.createdAt,
          count,
        },
        frames: [...frames],
      };
};

/**
 * Builds the `turns.list` use case.
 * @throws {AppError} `NOT_FOUND` for an unknown or deleted project (an empty page would read as a project with
 * no turns); `INVALID_INPUT` for a cursor the feed did not issue.
 */
export const makeListTurns =
  ({ feed, projects }: ListTurnsDeps): ListTurns =>
  (input) =>
    Promise.try(() => {
      requireProject(projects, input.projectId);
      const page = feed.page(input);
      return {
        items: page.items.flatMap((entry): TurnListEntry[] => {
          if (entry.kind === 'note') {
            return [{ kind: 'note', note: summarizeNote(entry.note) }];
          }
          if (entry.kind === 'import') {
            const upload = summarizeImport(entry);
            return upload === undefined ? [] : [upload];
          }
          return [
            {
              turn: summarizeTurn(entry.turn),
              frames: [...entry.frames],
              jobs: [...entry.jobs],
              notes: entry.notes.map(summarizeNote),
            },
          ];
        }),
        nextCursor: page.nextCursor,
      };
    });
