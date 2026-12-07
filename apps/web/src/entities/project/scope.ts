import { computed, inject, provide, ref } from 'vue';

import { projectName } from '../../shared/lib/index.ts';

import type { GenerationTarget } from './generation-target.ts';
import type {
  AnonymousStatus,
  CollectionId,
  Project,
  ProjectId,
  Side,
  ThreadId,
  WorkspaceId,
} from '@onart/contracts';
import type { InjectionKey, Ref } from 'vue';

/**
 * What the studio page is looking at, for the panels inside it (gallery, parameters, preview):
 * the selected project and its default thread «main». `favorites` is the «Обране» view over the favourites of every
 * project (no project, no thread); `trash` is «Кошик», the trashed frames of every project (no project, no thread
 * either). `threadId` is null until `threads.ensure` has answered. `workspaceId` is the workspace the page shows: the
 * one of the project in the route, else this device's last; the favourites and trash views, their counts and a new project are its.
 */
export interface ProjectScope {
  /** The selected project; null in the favourites view and while the list loads. */
  project: Readonly<Ref<Project | null>>;
  projectId: Readonly<Ref<ProjectId | null>>;
  threadId: Readonly<Ref<ThreadId | null>>;
  favorites: Readonly<Ref<boolean>>;
  /** The «Кошик» view is open. Absent where the page above has no trash view (the settings page): then it is false. */
  trash?: Readonly<Ref<boolean>>;
  /** The collection whose view is open (the frames of one collection, of every project; no project, no thread); null elsewhere. Absent where the page above has none: then it is null. */
  collection?: Readonly<Ref<CollectionId | null>>;
  /** The current workspace; null until the workspaces (and the route's project) are known. Absent where the page above has none. */
  workspaceId?: Readonly<Ref<WorkspaceId | null>>;
  /** The page shows the anonymous session: no «Показати в теці», and a frame is kept by moving it into a project. Absent where the page above has none: then it is false. */
  anonymous?: Readonly<Ref<boolean>>;
  /** Where «Згенерувати» sends a frame (`useGenerationTarget`): this view's project, or the last one on screen where the view has none. Absent: the view's own project (`generationTarget`). */
  target?: Readonly<Ref<GenerationTarget | null>>;
}

/** The scope's injection key: a page provides it through `provideProjectScope`, a test that mounts a widget as its root through `global.provide`. */
export const PROJECT_SCOPE: InjectionKey<ProjectScope> = Symbol('project-scope');

/** The collection whose view is open in `scope`, or null. */
export function openCollection(scope: ProjectScope): CollectionId | null {
  return scope.collection?.value ?? null;
}

/**
 * Where a frame generated from this view goes: the page's `target`, else the view's own project and thread (a scope that
 * carries none, such as a widget mounted alone); null when there is no project to send to.
 */
export function generationTarget(scope: ProjectScope): GenerationTarget | null {
  if (scope.target !== undefined) {
    return scope.target.value;
  }
  return scope.projectId.value === null || scope.threadId.value === null
    ? null
    : {
        projectId: scope.projectId.value,
        threadId: scope.threadId.value,
        name: scope.project.value === null ? '' : projectName(scope.project.value),
      };
}

/** Whether the trash view is open in `scope`. */
export function inTrash(scope: ProjectScope): boolean {
  return scope.trash?.value === true;
}

/** Whether the «Обране» view is open in the studio page above, read when called (false outside the page: a lone viewer, a test). */
export function useInFavorites(): () => boolean {
  const scope = inject(PROJECT_SCOPE, null);
  return () => scope?.favorites.value === true;
}

/**
 * Whether the view on screen gathers frames of several projects: «Обране» or a collection's view, where a tile and the viewer
 * say which project a frame lives in. A project's own view and the trash are not (false outside the page too).
 */
export function useFromElsewhere(): Readonly<Ref<boolean>> {
  const scope = inject(PROJECT_SCOPE, null);
  return computed(
    () => scope !== null && (scope.favorites.value || openCollection(scope) !== null),
  );
}

/** Makes `scope` available to everything below the calling page. */
export function provideProjectScope(scope: ProjectScope): void {
  provide(PROJECT_SCOPE, scope);
}

/** The scope of the studio page above; throws outside it. */
export function useProjectScope(): ProjectScope {
  const scope = inject(PROJECT_SCOPE);
  if (scope === undefined) {
    throw new Error('useProjectScope: no studio page above this component');
  }
  return scope;
}

const NO_WORKSPACE: Readonly<Ref<WorkspaceId | null>> = ref(null);

/** The current workspace of the studio page above, or a null one outside it (a new project then lands where the studio puts it). */
export function useScopeWorkspace(): Readonly<Ref<WorkspaceId | null>> {
  return inject(PROJECT_SCOPE, null)?.workspaceId ?? NO_WORKSPACE;
}

const NOT_ANONYMOUS: Readonly<Ref<boolean>> = ref(false);

/** Whether the studio page above shows the anonymous session; false outside the page. */
export function useScopeAnonymous(): Readonly<Ref<boolean>> {
  return inject(PROJECT_SCOPE, null)?.anonymous ?? NOT_ANONYMOUS;
}

/**
 * The side a thing is on, by the workspace it belongs to: `session` for the live anonymous session's workspace (`anonymous.status`),
 * `normal` for every other and for a thing that names none. Never the screen's side: a session job that ends while a normal project is
 * shown is still the session's. A project's workspace is in the project (`Project.workspaceId`); an event's in its envelope.
 */
export function sideOf(
  workspaceId: WorkspaceId | undefined,
  status: Pick<AnonymousStatus, 'active' | 'workspaceId'> | undefined,
): Side {
  return status?.active === true && workspaceId !== undefined && status.workspaceId === workspaceId
    ? 'session'
    : 'normal';
}
