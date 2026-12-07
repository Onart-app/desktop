import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';

import { projectName } from '../../shared/lib/index.ts';
import { projectsOf, useDefaultThread, useProjects } from './queries.ts';
import { useRecentProjects } from './recent-projects.ts';

import type { Project, ProjectId, ThreadId } from '@onart/contracts';
import type { ComputedRef } from 'vue';
import type { ProjectScope } from './scope.ts';

/** Where «Згенерувати» sends a frame: a project, its default thread «main», and the name the button's hint says. */
export interface GenerationTarget {
  projectId: ProjectId;
  threadId: ThreadId;
  name: string;
}

/**
 * The project last on screen (UI state, kept for this visit only: a reload forgets it): written while a project is
 * open, read in the views that hold no project of their own («Обране», a collection, the trash), so a frame generated there goes
 * to a project instead of nowhere. Not `useRecentProjects`: a project that was only moved into counts as used for the picker, but must
 * not change where «Обране» generates, so the two are kept apart.
 */
const useLastProjectStore = defineStore('last-project', () => {
  const projectId = ref<ProjectId | null>(null);
  return { projectId };
});

/**
 * The generation target of the studio page above (`ProjectScope.target`): the project on screen with its thread, else, in a view
 * with no project, the last project that was on screen when it still lives in the workspace shown. The anonymous session never
 * borrows a project, and never lends its own. A project on screen also counts as used for the project picker (`useRecentProjects`).
 */
export function useGenerationTarget(scope: ProjectScope): ComputedRef<GenerationTarget | null> {
  const last = useLastProjectStore();
  const recent = useRecentProjects();
  const projects = useProjects();
  const anonymous = computed(() => scope.anonymous?.value === true);

  watch(
    () => scope.projectId.value,
    (shown) => {
      if (shown !== null && !anonymous.value) {
        last.projectId = shown;
        recent.note(shown);
      }
    },
    { immediate: true },
  );

  /** The last project, while this view has none and it is still a project of the workspace on screen. */
  const borrowed = computed<Project | null>(() => {
    if (scope.projectId.value !== null || anonymous.value || last.projectId === null) {
      return null;
    }
    const here = projectsOf(projects.data.value, scope.workspaceId?.value ?? null);
    return here.find((project) => project.id === last.projectId) ?? null;
  });
  const lastThread = useDefaultThread(() => borrowed.value?.id ?? null);

  return computed(() => {
    if (scope.projectId.value !== null && scope.threadId.value !== null) {
      return {
        projectId: scope.projectId.value,
        threadId: scope.threadId.value,
        name: scope.project.value === null ? '' : projectName(scope.project.value),
      };
    }
    const thread = lastThread.data.value;
    return borrowed.value === null || thread === undefined
      ? null
      : {
          projectId: borrowed.value.id,
          threadId: thread.id,
          name: projectName(borrowed.value),
        };
  });
}
