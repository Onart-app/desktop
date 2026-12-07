import { defineStore } from 'pinia';
import { ref } from 'vue';

import type { ProjectId } from '@onart/contracts';

/** How many used projects are remembered; the picker shows the first few of them on top. */
const KEPT = 8;

/**
 * The projects last used, newest first (UI state, kept for this visit only): a project is used when it is shown, picked in the project
 * picker or moved into. `note` moves a project to the front. Not `useLastProjectStore` (the generation target): a move counts as used
 * for the picker here, but must not change where «Обране» generates.
 */
export const useRecentProjects = defineStore('recent-projects', () => {
  const ids = ref<ProjectId[]>([]);

  /** Marks `id` as used just now. */
  function note(id: ProjectId): void {
    ids.value = [id, ...ids.value.filter((one) => one !== id)].slice(0, KEPT);
  }

  return { ids, note };
});

/** How many recent projects stand on top of the picker before the rest. */
const RECENT_SHOWN = 3;

/**
 * The picker's projects: the used ones first (newest first, at most `RECENT_SHOWN`), then the rest in the order given. A `recent` id
 * that is not in `projects` (another workspace, deleted) is skipped, and so is `hide`.
 */
export function recentFirst<T extends { id: ProjectId }>(
  projects: readonly T[],
  recent: readonly ProjectId[],
  hide: ProjectId | null,
): T[] {
  const offered = projects.filter((project) => project.id !== hide);
  const top = recent
    .map((id) => offered.find((project) => project.id === id))
    .filter((project): project is T => project !== undefined)
    .slice(0, RECENT_SHOWN);
  const rest = offered.filter((project) => !top.includes(project));
  return [...top, ...rest];
}
