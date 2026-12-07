import { useQuery } from '@tanstack/vue-query';
import { computed, watch } from 'vue';

import {
  useActiveJobs,
  useFramePages,
  useFrameStore,
  useQueuePaused,
  useTurnPages,
} from '../../entities/frame/index.ts';
import {
  inTrash,
  openCollection,
  useProjectScope,
  useScopeAnonymous,
} from '../../entities/project/index.ts';
import { useGalleryMoving } from '../../entities/gallery-move/index.ts';
import { isNotFound, useStudioApi } from '../../shared/api/index.ts';
import { buildSections, votedOnly } from './sections.ts';
import { useGalleryView } from './view-store.ts';
import { DEFAULT_VOTE_VIEW, hidesVote, listedVote, voteFilterOf } from './vote-view.ts';

import type { FrameFilter } from '../../entities/frame/index.ts';
import type {
  AuthorKind,
  CollectionId,
  ProjectId,
  Vote,
  VoteFilter,
  WorkspaceId,
} from '@onart/contracts';
import type { Ref } from 'vue';

/**
 * Whether the «Додати зображення» bar is drawn: it stands where its result shows, in a project view (`inProject`) with every
 * frame in it, the user's or both authors', with a vote filter that lists the frames without a vote and not
 * the agents' only, and not while the gallery moves (`moving`). `author` is the one the list is asked for (`useListedAuthor`), so a view with no author filter counts as «all».
 */
function addDoorShown(
  author: AuthorKind | undefined,
  vote: VoteFilter | undefined,
  inProject: boolean,
  moving: boolean,
): boolean {
  return inProject && !moving && !votedOnly(vote) && author !== 'agent';
}

/** `addDoorShown` for the view on screen: it also follows whether the gallery is moving (`useGalleryMoving`). Call it in `setup`. */
function useAddDoor(
  author: Readonly<Ref<AuthorKind | undefined>>,
  vote: Readonly<Ref<VoteFilter | undefined>>,
  inProject: Readonly<Ref<boolean>>,
) {
  const moving = useGalleryMoving();
  return computed(() => addDoorShown(author.value, vote.value, inProject.value, moving.value));
}
/**
 * A request of the user's own that starts in the open project takes a vote filter that leaves out the frames without a vote back to «Усі»:
 * its pending tiles and new frames have no vote, so those views would show nothing of the work he just sent.
 */
function useLeadRequestReset(
  view: ReturnType<typeof useGalleryView>,
  projectId: Readonly<Ref<ProjectId | null>>,
  jobs: ReturnType<typeof useActiveJobs>,
): void {
  watch(
    () => {
      const project = projectId.value;
      return project === null || jobs.data.value === undefined
        ? undefined
        : {
            project,
            ids: jobs.data.value
              .filter((job) => job.projectId === project && job.author === 'user')
              .map((job) => job.id),
          };
    },
    (now, before) => {
      // the jobs of a view just opened (the first answer, another project) are not new work
      if (
        before?.project === now?.project &&
        now?.ids.some((id) => before?.ids.includes(id) === false) === true
      ) {
        if (votedOnly(voteFilterOf(view.filter))) {
          view.filter = DEFAULT_VOTE_VIEW;
        }
      }
    },
  );
}

/** What `frameFilter` decides from: the view, its project and workspace, and the vote and author filters in force. */
interface FilterState {
  trash: boolean;
  favorites: boolean;
  /** The collection whose view is open, or null. */
  collection: CollectionId | null;
  projectId: ProjectId | null;
  workspaceId: WorkspaceId | null;
  vote: VoteFilter | undefined;
  author: AuthorKind | undefined;
  /** The search text, trimmed: the list is narrowed to the frames that match it; '' is no search. */
  query: string;
}

/**
 * The list the view asks `frames.list` for, or null while it has nothing to ask: «Кошик» and «Обране» span the
 * projects of the workspace on screen and wait until it is known; a collection's view spans every project its frames
 * lie in and needs only the collection; a project view waits for its project. A search text narrows any of them.
 */
export function frameFilter(state: FilterState): FrameFilter | null {
  const view = viewFilter(state);
  return view === null || state.query === '' ? view : { ...view, query: state.query };
}

/** The list of the open view, before a search narrows it. */
function viewFilter(state: FilterState): FrameFilter | null {
  const { workspaceId, vote, author } = state;
  if (state.trash) {
    return workspaceId === null ? null : { projectId: null, trashed: true, workspaceId };
  }
  if (state.collection !== null) {
    return { projectId: null, collection: state.collection };
  }
  if (state.projectId === null) {
    return state.favorites && workspaceId !== null
      ? { projectId: null, workspaceId, favorite: true, author }
      : null;
  }
  return { projectId: state.projectId, vote, author };
}

/**
 * What `frames.list` keeps by vote (and so which votes hide a frame): the filter's own in a project; «Обране», the trash
 * (`aside`) and the anonymous session, which has no votes and lists every frame whatever filter an earlier project left
 * in the view, list every frame, whatever its vote.
 */
function useListedVote(view: ReturnType<typeof useGalleryView>, aside: Readonly<Ref<boolean>>) {
  const anonymous = useScopeAnonymous();
  const unvoted = computed(() => aside.value || anonymous.value);
  const vote = computed<VoteFilter | undefined>(() => listedVote(view.filter, unvoted.value));
  const hides = (next: Vote | null) => hidesVote(view.filter, unvoted.value, next);
  const voteOnly = computed(() => votedOnly(vote.value));
  return { vote, hidesVote: hides, voteOnly };
}

/**
 * Whose frames `frames.list` keeps: the author filter's choice in a project. «Обране», «Кошик» (`aside`) and the anonymous session
 * have no author filter (the toolbar hides it; no agent reaches the session), so a choice made in a project never narrows them.
 */
function useListedAuthor(view: ReturnType<typeof useGalleryView>, aside: Readonly<Ref<boolean>>) {
  const anonymous = useScopeAnonymous();
  return computed<AuthorKind | undefined>(() =>
    aside.value || anonymous.value || view.author === 'all' ? undefined : view.author,
  );
}

/** How many frames the sections hold. */
function countFrames(sections: ReturnType<typeof buildSections>): number {
  return sections.reduce(
    (sum, section) => sum + section.entries.filter((entry) => entry.kind === 'frame').length,
    0,
  );
}

/** The jobs that wait or run in the open project, by the author filter, drawn as pending tiles: none while `hidden`. */
function usePendingJobs(
  jobs: ReturnType<typeof useActiveJobs>,
  projectId: Readonly<Ref<ProjectId | null>>,
  author: Readonly<Ref<AuthorKind | undefined>>,
  hidden: Readonly<Ref<boolean>>,
) {
  return computed(() =>
    hidden.value
      ? []
      : (jobs.data.value ?? []).filter(
          (job) =>
            job.projectId === projectId.value &&
            (author.value === undefined || (author.value === 'user') === (job.author === 'user')),
        ),
  );
}

/** The queue's count of each request in its spell, from the `system.status` the page already keeps (the queue popover's rows read it too): the pending tile's «2 / 4». */
function useQueueTurns() {
  const { orpc } = useStudioApi();
  const status = useQuery(orpc.system.status.queryOptions());
  return computed(() => status.data.value?.queue.turns);
}

/**
 * What the gallery shows, from the studio's queries and the view the user chose: a project's
 * frames, newest first, in pages (or the favourites of every project), or the project's requests with
 * their frames when grouped; the jobs that wait or run come first. Grouping needs a project, so the
 * «Обране» view is never grouped. «Кошик» lists the trashed frames of every project, newest first: no groups, no vote
 * or author filter, no pending tiles. Returns the sections to lay out and the paging and loading state
 * of whichever query is on, whether the queue is paused (pending tiles stop breathing) and whether the add door
 * (`addDoor`) is drawn in this view. `cut` says a vote or author filter is in force: the list is a cut of the project, so the frame beside a
 * tile is not its neighbour in the project's order.
 */
export function useGalleryData() {
  const scope = useProjectScope();
  const view = useGalleryView();
  const { projectId, favorites } = scope;
  const trash = computed(() => inTrash(scope));
  const collection = computed(() => openCollection(scope));
  const aside = computed(() => trash.value || favorites.value || collection.value !== null);
  // a search shows the matching frames as tiles: the requests they came from are not what it finds
  const query = computed(() => view.search.trim());
  const grouped = computed(
    () => view.grouped && !aside.value && projectId.value !== null && query.value === '',
  );
  const { vote, hidesVote: hides, voteOnly } = useListedVote(view, aside);
  const author = useListedAuthor(view, aside);
  const filter = computed(() =>
    frameFilter({
      trash: trash.value,
      favorites: favorites.value,
      collection: collection.value,
      projectId: projectId.value,
      workspaceId: scope.workspaceId?.value ?? null,
      vote: vote.value,
      author: author.value,
      query: query.value,
    }),
  );

  const frames = useFramePages(() => (grouped.value ? null : filter.value));
  const jobs = useActiveJobs();
  const store = useFrameStore();
  const paused = useQueuePaused();
  const turnProgress = useQueueTurns();
  useLeadRequestReset(view, projectId, jobs);
  // pending tiles have no vote and match no text, so a liked-only or disliked-only view and a search have none
  const pendingJobs = usePendingJobs(
    jobs,
    projectId,
    author,
    computed(() => voteOnly.value || query.value !== ''),
  );
  // a request's aspect gives a pending tile its shape; the first page of requests is enough for jobs in flight
  const turns = useTurnPages(
    () => (grouped.value || pendingJobs.value.length > 0 ? projectId.value : null),
    author,
  );

  const inProject = computed(() => projectId.value !== null && !favorites.value && !trash.value);
  const addDoor = useAddDoor(author, vote, inProject);

  const sections = computed(() =>
    buildSections({
      frames: frames.data.value?.pages.flatMap((page) => page.items) ?? [],
      turns: turns.data.value?.pages.flatMap((page) => page.items) ?? [],
      jobs: pendingJobs.value,
      turnProgress: turnProgress.value,
      grouped: grouped.value,
      vote: vote.value,
      hidden: store.discardingTiles,
      days: !aside.value,
    }),
  );

  const paged = computed(() => (grouped.value ? turns : frames));
  /** Nothing to draw yet: no project to ask about, or its first page is on the way. */
  const loading = computed(() => filter.value === null || paged.value.isPending.value);
  // a project deleted under the open view answers NOT_FOUND from `turns.list`: the project is gone, nothing failed (no state, no toast)
  const failed = computed(() => paged.value.isError.value && !isNotFound(paged.value.error.value));

  const frameCount = computed(() => countFrames(sections.value));

  return {
    sections,
    grouped,
    trash,
    vote,
    hidesVote: hides,
    voteOnly,
    cut: computed(
      () => vote.value !== undefined || author.value !== undefined || query.value !== '',
    ),
    loading,
    failed,
    paused,
    addDoor: computed(() => addDoor.value && query.value === ''),
    frameCount,
    hasNext: computed(() => paged.value.hasNextPage.value),
    loadingNext: computed(() => paged.value.isFetchingNextPage.value),
    fetchNext: () => paged.value.fetchNextPage(),
    retry: () => paged.value.refetch(),
  };
}
