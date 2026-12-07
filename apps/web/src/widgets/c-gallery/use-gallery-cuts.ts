import { computed } from 'vue';

import {
  useHasTwoAuthors,
  useProjects,
  useProjectScope,
  useScopeAnonymous,
  useVoteCounts,
} from '../../entities/project/index.ts';
import { useGalleryView } from './view-store.ts';
import { hidesFrames, showsDefaultFrames } from './vote-view.ts';

import type { Ref } from 'vue';
import type { useGalleryData } from './gallery-data.ts';

/** What `useGalleryCuts` needs from the gallery. */
export interface GalleryCutsDeps {
  data: ReturnType<typeof useGalleryData>;
  /** A single project's view: not «Обране», the trash or a collection. */
  projectView: Readonly<Ref<boolean>>;
}

/**
 * The cuts made on a project (the vote and author filters) and what they leave: the facts the toolbar draws only what can
 * work by (the author filter beside two authors; none of them in a project with no frames; the count on each vote chip)
 * and the way out of an empty view (`showAll`). Pure views of the data and the view; call it in `setup`.
 */
export function useGalleryCuts({ data, projectView }: GalleryCutsDeps) {
  const view = useGalleryView();
  const scope = useProjectScope();
  const anonymous = useScopeAnonymous();
  const projects = useProjects();
  const twoAuthors = useHasTwoAuthors(scope.projectId);
  const counts = useVoteCounts(scope.projectId);
  /** How many frames each vote chip holds, short; a chip is without one while its count is on the way. */
  const voteCounts = computed(() => ({
    none: counts.none.value,
    like: counts.like.value,
    dislike: counts.dislike.value,
  }));

  /** The project on screen has no active frame (`projects.list` counts them, kept live by the events). */
  const projectEmpty = computed(
    () => projects.data.value?.find((one) => one.id === scope.projectId.value)?.frames === 0,
  );

  /**
   * The project on screen has no frame, no waiting job and no cut in force.
   */
  const noFrames = computed(
    () =>
      projectView.value &&
      projectEmpty.value &&
      data.sections.value.length === 0 &&
      showsDefaultFrames(view.filter),
  );

  /** The author filter is worth drawing: two authors have frames here, or a choice is in force and must be reachable. */
  const authors = computed(() => twoAuthors.value || view.author !== 'all');

  /** The project has no frame and no cut: its head keeps the name alone, since no vote, grouping, author or size control can do anything yet. */
  const bare = computed(() => noFrames.value && view.author === 'all');

  /** A filter hides frames on a project's view that has some: an empty view may be empty only because of it. */
  const cutInForce = computed(
    () =>
      projectView.value &&
      !anonymous.value &&
      (hidesFrames(view.filter) || view.author !== 'all') &&
      !projectEmpty.value &&
      // a text that matches nothing is the empty view's own word; the cuts are not what hid the frames
      view.search.trim() === '',
  );

  /** Takes both cuts away: every frame of every author. */
  function showAll(): void {
    view.filter = 'all';
    view.author = 'all';
  }

  return { authors, bare, voteCounts, cutInForce, showAll };
}
