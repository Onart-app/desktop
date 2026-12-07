import type {
  Author,
  JobId,
  ProjectId,
  Thread,
  ThreadId,
  Turn,
  TurnFrameSummary,
  TurnId,
  TurnJobSummary,
  TurnsListInput,
} from '@onart/contracts';

/**
 * Where threads are kept (infra: SQLite). Synchronous like `ProjectRepository`: one writer,
 * so ensure-by-slug cannot create a thread twice.
 */
export interface ThreadRepository {
  findById(id: ThreadId): Thread | undefined;
  findBySlug(projectId: ProjectId, slug: string): Thread | undefined;
  /** @throws {AppError} `CONFLICT` when the project already has this slug. */
  insert(thread: Thread): void;
}

/** Where turns are kept (infra: SQLite). Synchronous: one writer. */
export interface TurnRepository {
  /** @throws {AppError} `CONFLICT` when the id is taken. */
  insert(turn: Turn): void;
  /** Appends job ids to the turn's `jobIds`, in order (`generate.more`); the stored request never changes. */
  appendJobs(id: TurnId, jobIds: readonly JobId[]): void;
  findById(id: TurnId): Turn | undefined;
  /** The thread's turns, oldest first: the feed grows at the bottom. */
  listByThread(threadId: ThreadId): Turn[];
  /** The author's newest generation turn in the thread: what an agent's note is about by default. */
  newestGenerateBy(threadId: ThreadId, author: Author): GenerateTurn | undefined;
}

/** A generation turn as `Turn` types it. */
export type GenerateTurn = Extract<Turn, { kind: 'generate' }>;

/** A note turn as `Turn` types it. */
export type NoteTurn = Extract<Turn, { kind: 'note' }>;

/** An import turn as `Turn` types it: one `frames.import` call that added frames. */
export type ImportTurn = Extract<Turn, { kind: 'import' }>;

/** A note of the feed with the slices of the frames it names (those that exist), in its order. */
export interface TurnFeedNote {
  readonly turn: NoteTurn;
  readonly frames: readonly TurnFrameSummary[];
}

/** One turn of the feed with the rows that belong to it. */
export interface TurnFeedEntry {
  readonly turn: GenerateTurn;
  /** Every frame of the turn, trashed ones too (the status tells), oldest first. */
  readonly frames: readonly TurnFrameSummary[];
  /** Every job of the turn, oldest first. */
  readonly jobs: readonly TurnJobSummary[];
  /** The notes about the turn, oldest first. */
  readonly notes: readonly TurnFeedNote[];
}

/** An import turn of the feed with the frames it added (trashed ones too: the status tells), oldest first. */
export interface TurnFeedImport {
  readonly turn: ImportTurn;
  readonly frames: readonly TurnFrameSummary[];
}

/** One entry of a feed page: a generation turn with its rows, a note about no turn, or an import turn. */
export type TurnFeedItem =
  | ({ readonly kind: 'generate' } & TurnFeedEntry)
  | { readonly kind: 'note'; readonly note: TurnFeedNote }
  | ({ readonly kind: 'import' } & TurnFeedImport);

/** One page of the feed; `nextCursor` is null on the last page. */
export interface TurnFeedPage {
  readonly items: readonly TurnFeedItem[];
  readonly nextCursor: string | null;
}

/**
 * Read side of `turns.list` (infra: SQLite). A page costs a fixed number of queries, however
 * many turns it holds. Synchronous like the other repositories.
 */
export interface TurnFeed {
  /**
   * Generation and import turns of the project (or one thread) and the notes about no turn, newest first;
   * the notes about a turn come with it. `filter.author` applies to turns and notes alike.
   * @throws {AppError} `INVALID_INPUT` for a cursor it did not issue.
   */
  page(filter: TurnsListInput): TurnFeedPage;
}
