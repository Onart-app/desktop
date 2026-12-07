import { FrameIdSchema, WorkspaceIdSchema } from '@onart/contracts';

import { isAnonymous, workspaceOnScreen } from '../../entities/workspace/index.ts';

import type { Collection, FrameId, Project, Workspace, WorkspaceId } from '@onart/contracts';

/** What the route says of the page: the route's name, its ids and the query keys the window reads. */
export interface RouteFacts {
  name: string;
  projectId: string | null;
  collectionId: string | null;
  query: Readonly<Record<string, unknown>>;
}

/** The lists the scene is read from; `undefined` while a list has not come. */
export interface SceneLists {
  workspaces: readonly Workspace[] | undefined;
  projects: readonly Project[] | undefined;
  collections: readonly Collection[] | undefined;
}

/** What is on the window's screen. */
export interface Scene {
  /** The route's page: `project`, `favorites`, `collection`, `trash` or `studio` (`/` before it lands on a project). */
  view: string;
  workspace: Workspace | null;
  project: Project | null;
  collection: Collection | null;
  frame: FrameId | null;
  compare: FrameId | null;
  /** The settings section open over the page; `''` is the list; null: closed. */
  settings: string | null;
  /** The anonymous session is the workspace on screen. */
  anonymous: boolean;
  /** The anonymous session is on screen, or the lists that say so have not come: the window acts on nothing. */
  busy: boolean;
}

const parsedId = <T>(
  schema: { safeParse: (v: unknown) => { success: boolean; data?: T } },
  v: unknown,
): T | null => {
  const parsed = schema.safeParse(v);
  return parsed.success ? (parsed.data ?? null) : null;
};

/** A list the route's answer depends on has not come. */
const isWaiting = (route: RouteFacts, lists: SceneLists): boolean =>
  lists.workspaces === undefined ||
  (route.projectId !== null && lists.projects === undefined) ||
  (route.collectionId !== null && lists.collections === undefined);

/**
 * What the window shows (pure): the workspace follows the project of the route, else the `ws` of the side views, else the device's
 * last (`workspaceOnScreen`, the one rule the studio page uses). `busy` is true while the anonymous session is the workspace on screen
 * and while a list the answer depends on has not come, so a window never acts on what it cannot yet see.
 */
export function sceneOf(
  route: RouteFacts,
  lists: SceneLists,
  remembered: WorkspaceId | null,
): Scene {
  const project = lists.projects?.find((one) => one.id === route.projectId) ?? null;
  const collection = lists.collections?.find((one) => one.id === route.collectionId) ?? null;
  const waiting = isWaiting(route, lists);
  const named =
    parsedId<WorkspaceId>(WorkspaceIdSchema, route.query.ws) ?? collection?.workspaceId ?? null;
  const workspace = waiting
    ? null
    : workspaceOnScreen(lists.workspaces, remembered, project, named);
  return {
    view: route.name,
    workspace,
    project,
    collection,
    frame: parsedId<FrameId>(FrameIdSchema, route.query.frame),
    compare: parsedId<FrameId>(FrameIdSchema, route.query.vs),
    settings: typeof route.query.settings === 'string' ? route.query.settings : null,
    anonymous: isAnonymous(workspace),
    busy: waiting || isAnonymous(workspace),
  };
}
