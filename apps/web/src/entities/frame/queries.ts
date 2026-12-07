import { FrameIdSchema } from '@onart/contracts';
import { skipToken, useInfiniteQuery, useQueries, useQuery } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { isNotFound, useStudioApi } from '../../shared/api/index.ts';

import type {
  AuthorKind,
  CollectionId,
  Frame,
  FrameId,
  JobState,
  LlmTask,
  ProjectId,
  VoteFilter,
  WorkspaceId,
} from '@onart/contracts';
import type { MaybeRefOrGetter, Ref } from 'vue';

/** Frames per `frames.list` page: a few screens, so the first page fills the view and the next one is ready. */
export const FRAME_PAGE = 100;
/** Turns per `turns.list` page of the grouped gallery. */
const TURN_PAGE = 20;

/** The job states whose tiles the gallery shows while they wait or run (`waiting_model`: a model is not held). */
const ACTIVE_JOB_STATES: readonly JobState[] = [
  'queued',
  'waiting_gpu',
  'waiting_model',
  'starting',
  'running',
];

/** The most active jobs one `jobs.list` call asks for (the contract's cap is 500; a queue this long is not real). */
const ACTIVE_JOB_LIMIT = 200;

/** What the gallery lists: a project's frames, the favourites of every project (`projectId` null, `favorite`), or the trashed ones of every project (`trashed`). */
export interface FrameFilter {
  projectId: ProjectId | null;
  /** The workspace whose projects a list with no project spans (the favourites and trashed views). */
  workspaceId?: WorkspaceId | undefined;
  /** Only the trashed frames (the «Кошик» view); the list then has no project, no vote and no author filter. */
  trashed?: boolean | undefined;
  /**
   * What the list keeps by the user's vote: the frames of a set of the buckets «no vote · liked · disliked» (`VoteFilter`);
   * absent: every frame, the trash's.
   */
  vote?: VoteFilter | undefined;
  /** `true`: only the frames in «Обране», across the projects of `workspaceId` when `projectId` is null. */
  favorite?: boolean | undefined;
  /** Only the frames in this collection, of every project; the collection's id is its scope, so no project and no workspace. */
  collection?: CollectionId | undefined;
  /** Only the user's frames (`user`) or only the agents' (`agent`); absent: both (the «Усі · Мої · Claude» filter). */
  author?: AuthorKind | undefined;
  /** Only the frames that match this text: the studio says which, over the whole list; absent: no search. */
  query?: string | undefined;
}

/**
 * The pages of `frames.list` for `filter`, newest first, cursor by cursor (`fetchNextPage`). Events keep
 * the pages live (`event-cache.ts`), so they never go stale on their own. Idle while `filter` is null.
 */
export function useFramePages(filter: MaybeRefOrGetter<FrameFilter | null>) {
  const { orpc } = useStudioApi();
  return useInfiniteQuery(
    orpc.frames.list.infiniteOptions({
      input: computed(() => {
        const of = toValue(filter);
        if (of === null) {
          return skipToken;
        }
        return (cursor: string | undefined) => ({
          ...(of.projectId === null ? {} : { projectId: of.projectId }),
          ...(of.workspaceId === undefined ? {} : { workspaceId: of.workspaceId }),
          ...(of.trashed === true ? { trashed: true } : {}),
          ...(of.vote === undefined ? {} : { vote: of.vote }),
          ...(of.favorite === undefined ? {} : { favorite: of.favorite }),
          ...(of.collection === undefined ? {} : { collection: of.collection }),
          ...(of.author === undefined ? {} : { author: of.author }),
          ...(of.query === undefined ? {} : { query: of.query }),
          limit: FRAME_PAGE,
          ...(cursor === undefined ? {} : { cursor }),
        });
      }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last) => last.nextCursor ?? undefined,
      staleTime: Infinity,
      shallow: true,
    }),
  );
}

/**
 * The pages of `turns.list` of a project, newest first: what «Групувати за запитом» groups by (the generation
 * turns with the agent's notes about them, and standalone notes), and where a pending tile finds the aspect of
 * its request. `author` keeps the user's turns or the agents'. Idle while `projectId` is null. A project that was deleted answers `NOT_FOUND`: not retried.
 */
export function useTurnPages(
  projectId: MaybeRefOrGetter<ProjectId | null>,
  author?: MaybeRefOrGetter<AuthorKind | undefined>,
) {
  const { orpc } = useStudioApi();
  return useInfiniteQuery(
    orpc.turns.list.infiniteOptions({
      input: computed(() => {
        const id = toValue(projectId);
        const kind = toValue(author);
        if (id === null) {
          return skipToken;
        }
        return (cursor: string | undefined) => ({
          projectId: id,
          ...(kind === undefined ? {} : { author: kind }),
          limit: TURN_PAGE,
          ...(cursor === undefined ? {} : { cursor }),
        });
      }),
      initialPageParam: undefined as string | undefined,
      getNextPageParam: (last) => last.nextCursor ?? undefined,
      staleTime: Infinity,
      shallow: true,
      // a deleted project answers NOT_FOUND: it is gone, so asking again helps nothing (the gallery leaves it quiet, `isNotFound`)
      retry: (count, error) => count < 1 && !isNotFound(error),
    }),
  );
}

/** What the studio says of one frame: its record, and `unknown` once it answers `NOT_FOUND`; neither while the record is read or after a read that failed. */
export interface FrameRecord {
  frame: Frame | undefined;
  unknown: boolean;
}

/**
 * The record of each of `ids` that names a gallery frame (an uploaded file has none), by id, read with `frames.get`, which the
 * frames' events keep current. `NOT_FOUND` is not retried.
 */
export function useFrameRecords(
  ids: Readonly<Ref<readonly string[]>>,
): Readonly<Ref<ReadonlyMap<string, FrameRecord>>> {
  const { orpc } = useStudioApi();
  const frameIds = computed(() =>
    ids.value.flatMap((id) => {
      const parsed = FrameIdSchema.safeParse(id);
      return parsed.success ? [parsed.data] : [];
    }),
  );
  return useQueries({
    queries: computed(() =>
      frameIds.value.map((id) =>
        orpc.frames.get.queryOptions({
          input: { id },
          retry: (count: number, error: unknown) => count < 1 && !isNotFound(error),
        }),
      ),
    ),
    combine: (results) =>
      new Map<string, FrameRecord>(
        results.flatMap((result, index) => {
          const id = frameIds.value[index];
          const record = { frame: result.data, unknown: isNotFound(result.error) };
          return id === undefined ? [] : [[id, record] as const];
        }),
      ),
  });
}

/** The jobs that wait or run, of every project, oldest first as the studio lists them; the gallery filters its own. */
export function useActiveJobs() {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.jobs.list.queryOptions({
      input: { states: [...ACTIVE_JOB_STATES], limit: ACTIVE_JOB_LIMIT },
      staleTime: Infinity,
      shallow: true,
    }),
  );
}

/**
 * The frames a job that waits or runs reads (`Job.reads`, from `useActiveJobs`): as a ref, the init image, the mask or a procedure's source.
 * The studio refuses to trash, move or delete such a frame, so a door of those acts offers none for it. Call it in `setup`.
 */
export function useFramesInUse() {
  const active = useActiveJobs();
  return computed<ReadonlySet<FrameId>>(
    () => new Set((active.data.value ?? []).flatMap((job) => job.reads ?? [])),
  );
}

/** Whether the studio's queue is paused (`system.status`, patched live by `queue.status`): the tiles that wait say «пауза». */
export function useQueuePaused() {
  const { orpc } = useStudioApi();
  const status = useQuery(orpc.system.status.queryOptions());
  return computed(() => status.data.value?.queue.paused === true);
}

const NO_LLM_TASKS: readonly LlmTask[] = [];

/**
 * The calls to the local LLM that hold or wait for the GPU lane (`system.status` `queue.llm`, patched live by
 * `queue.status`): the one that holds the lane first, then the waiting ones. Empty for a studio
 * whose status carries none.
 */
export function useLlmTasks() {
  const { orpc } = useStudioApi();
  const status = useQuery(orpc.system.status.queryOptions());
  return computed<readonly LlmTask[]>(
    // an older studio answers no `llm` at all
    () => (status.data.value?.queue as { llm?: LlmTask[] } | undefined)?.llm ?? NO_LLM_TASKS,
  );
}

/** The engine's state (`system.status`, patched live by `engine.status`), for the words of the jobs that wait on it. */
export function useEngineState() {
  const { orpc } = useStudioApi();
  const status = useQuery(orpc.system.status.queryOptions());
  return computed(() => status.data.value?.engine.state);
}
