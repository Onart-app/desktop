import { skipToken, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, toValue } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { COUNT_LIMIT, countLabel, unvotedLabel } from './frame-count.ts';

import { DEFAULT_THREAD_SLUG } from '@onart/contracts';

import type { AuthorKind, FrameId, Project, ProjectId, Vote, WorkspaceId } from '@onart/contracts';
import type { MaybeRefOrGetter } from 'vue';

/**
 * The projects of the studio in the panel's order (the pinned by pin time, then the rest by last activity), each with its
 * activity time and its count of active frames; kept live by `project.created` / `project.updated` and by the
 * events that move an activity or a count. An entry is a project: every consumer reads it as one.
 */
export function useProjects() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.projects.list.queryOptions());
}

/**
 * Looks at the folder of the project that was just opened again (`projects.list` with `recheck`: the studio keeps its answer about a
 * folder for minutes), and writes the fresh list where the panel and the gallery read it. A failed call leaves the last list. Call it in
 * `setup`; the returned function takes the project that is opened.
 */
export function useRecheckOnOpen(): (id: ProjectId) => Promise<void> {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  return async (id) => {
    try {
      const list = await client.projects.list({ recheck: id });
      queryClient.setQueryData(orpc.projects.list.key({ type: 'query' }), list);
    } catch {
      // the list keeps its last answer: a folder that went missing shows at the next event
    }
  };
}

/** The projects of one workspace, in the order of `list`; none while the list or the workspace is not known. */
export function projectsOf<T extends Pick<Project, 'workspaceId'>>(
  list: readonly T[] | undefined,
  workspaceId: WorkspaceId | null,
): T[] {
  return workspaceId === null
    ? []
    : (list ?? []).filter((project) => project.workspaceId === workspaceId);
}

/**
 * The projects of a workspace in the studio's panel order, live like `useProjects`: what the panel lists, what
 * decides whether the workspace is empty, and where a pick of the workspace lands. Empty while the workspace is not known.
 */
export function useWorkspaceProjects(workspaceId: MaybeRefOrGetter<WorkspaceId | null>) {
  const projects = useProjects();
  return computed(() => projectsOf(projects.data.value, toValue(workspaceId)));
}

/**
 * The project's default thread «main», created on first use (`threads.ensure`); idle while
 * `projectId` is null. Generation from the UI goes to this thread.
 */
export function useDefaultThread(projectId: MaybeRefOrGetter<ProjectId | null>) {
  const { orpc } = useStudioApi();
  return useQuery(
    orpc.threads.ensure.queryOptions({
      input: computed(() => {
        const id = toValue(projectId);
        return id === null ? skipToken : { projectId: id, slug: DEFAULT_THREAD_SLUG };
      }),
      staleTime: Infinity,
    }),
  );
}

/**
 * What a frame count is taken over: the favourites («Обране») or the trashed frames (a purged one never counts) of every project of
 * one workspace; a project's own count comes with `projects.list`.
 */
export type FrameCountFilter = ({ favorite: true } | { trashed: true }) & {
  workspaceId: WorkspaceId;
};

/**
 * What a project's own frames are counted by: the liked ones, the disliked ones, or those of one author. Beside the project's
 * total, which comes with `projects.list`.
 */
type ProjectCountFilter = { projectId: ProjectId } & ({ vote: Vote } | { author: AuthorKind });

/** One page of `frames.list` asked only to count (and, for the trash, to name its frames); `limit` is the page's size. */
function useCountPage(
  filter: MaybeRefOrGetter<FrameCountFilter | ProjectCountFilter | null>,
  limit = COUNT_LIMIT,
) {
  const { orpc } = useStudioApi();
  const page = useQuery(
    orpc.frames.list.queryOptions({
      input: computed(() => {
        const of = toValue(filter);
        return of === null ? skipToken : { ...of, limit };
      }),
    }),
  );
  return page.data;
}

/**
 * A project's frames without a vote, the liked and the disliked as short labels (`12`, `500+`), each null while it loads or without a project: the
 * counts the vote filter's chips carry. The liked and the disliked read the same pages as the list under that filter, so an event that moves a vote
 * refreshes them; the frames without a vote are the project's total less those two (`unvotedLabel`): they are most of a project, and a page of them,
 * read again on every event, would be nearly all its frames.
 */
export function useVoteCounts(projectId: MaybeRefOrGetter<ProjectId | null>) {
  const projects = useProjects();
  const pageOf = (vote: Vote) =>
    useCountPage(() => {
      const id = toValue(projectId);
      return id === null ? null : { projectId: id, vote };
    });
  const liked = pageOf('like');
  const disliked = pageOf('dislike');
  const total = computed(
    () => projects.data.value?.find((one) => one.id === toValue(projectId))?.frames,
  );
  return {
    none: computed(() => unvotedLabel(total.value, liked.value, disliked.value)),
    like: computed(() => countLabel(liked.value)),
    dislike: computed(() => countLabel(disliked.value)),
  };
}

/**
 * Whether a project holds frames of both authors, the user's and an agent's: the one case where the author filter has something to
 * choose between. False while either answer is on its way, and without a project. One frame of each is asked for.
 */
export function useHasTwoAuthors(projectId: MaybeRefOrGetter<ProjectId | null>) {
  const holds = (author: AuthorKind) => {
    const data = useCountPage(() => {
      const id = toValue(projectId);
      return id === null ? null : { projectId: id, author };
    }, 1);
    return computed(() => (data.value?.items.length ?? 0) > 0);
  };
  const user = holds('user');
  const agent = holds('agent');
  return computed(() => user.value && agent.value);
}

/**
 * The number of frames of a filter as a short label (`14`, `500+`), null while loading (and for a null filter, which asks nothing). It reads one
 * page of `frames.list`, which every `frame.created` and `frame.updated` refetches.
 */
export function useFrameCount(filter: MaybeRefOrGetter<FrameCountFilter | null>) {
  const data = useCountPage(filter);
  return computed(() => countLabel(data.value));
}

/** The trash as the counting page sees it: the ids of its frames (at most a page) and whether more follow. */
interface TrashedFrames {
  readonly ids: readonly FrameId[];
  /** The trash has more frames than the page named. */
  readonly more: boolean;
}

/**
 * The frames in the trash of a workspace as the «Кошик» row counts them (the same query, so the number the user reads in the
 * panel and the one «Очистити кошик» asks about are one): null while it loads or while there is no workspace. Up to a page
 * (500) of ids; `more` when the trash is bigger.
 */
export function useTrashedFrames(workspaceId: MaybeRefOrGetter<WorkspaceId | null>) {
  const data = useCountPage(() => {
    const id = toValue(workspaceId);
    return id === null ? null : { trashed: true, workspaceId: id };
  });
  return computed<TrashedFrames | null>(() =>
    data.value === undefined
      ? null
      : { ids: data.value.items.map((item) => item.id), more: data.value.nextCursor !== null },
  );
}
