import { watch } from 'vue';

import type { Collection, Project, Side, WorkspaceId } from '@onart/contracts';
import type { Router, RouteLocationNormalizedLoaded } from 'vue-router';

/** What `useSidePlace` reads of the studio to say whose a remembered place is. */
interface PlaceFacts {
  /** True while the page shows the anonymous session. */
  anonymous: () => boolean;
  projects: () => readonly Pick<Project, 'id' | 'workspaceId'>[] | undefined;
  collections: () => readonly Pick<Collection, 'id' | 'workspaceId'>[] | undefined;
  /** This device's last workspace: the one «Обране» and «Кошик» show without a `ws`. */
  lastId: () => WorkspaceId | null;
}

/** What the page asks of the remembered places. */
interface SidePlace {
  /**
   * The route to go back to when the user comes to `workspaceId` on `side`: the one he left that side at, when it was in that workspace
   * (a project, a collection, «Обране» or «Кошик» of it, the open frame and the query with it), else null: the caller opens the first project.
   */
  placeIn: (side: Side, workspaceId: WorkspaceId) => string | null;
}

/** «Обране» and «Кошик» carry no workspace of their own: they show the device's last one's. */
const isDeviceView = (name: unknown): boolean => name === 'favorites' || name === 'trash';

/** The key of the normal side's remembered place in the tab's `sessionStorage`: it survives a reload of the window and goes with the tab. */
const NORMAL_PLACE_KEY = 'onart.normal-place';

/** The normal side's place stored for this tab; null when none or the storage cannot be read (a blocked store only costs the place). */
function storedPlace(storage: () => Storage): string | null {
  try {
    return storage().getItem(NORMAL_PLACE_KEY);
  } catch {
    return null;
  }
}

/** Stores the normal side's place for this tab; a blocked store only costs the place. */
function storePlace(storage: () => Storage, path: string): void {
  try {
    storage().setItem(NORMAL_PLACE_KEY, path);
  } catch {
    // a blocked store: the place lives until the next reload
  }
}

/**
 * The place of each side: when the window changes side, the route it leaves is remembered for that side, so coming back lands there
 * and not on the workspace's first project. The normal side's place also lives in the tab's `sessionStorage`, so a reload of the window
 * while the session is on screen keeps it (it names no content but ids of the user's own projects). The session's place lives only as
 * long as the page does and is checked against the session's own workspace when used, so a place of an ended session is never taken.
 */
export function useSidePlace(
  router: Router,
  route: RouteLocationNormalizedLoaded,
  facts: PlaceFacts,
  storage: () => Storage = () => window.sessionStorage,
): SidePlace {
  const places: Record<Side, string | null> = { normal: storedPlace(storage), session: null };
  let side: Side = facts.anonymous() ? 'session' : 'normal';
  // sync: the route has changed and `anonymous` already reads the new one, while `before` is still the place of the side that left
  watch(
    () => route.fullPath,
    (_now, before) => {
      const now: Side = facts.anonymous() ? 'session' : 'normal';
      if (now !== side) {
        places[side] = before;
        if (side === 'normal') {
          storePlace(storage, before);
        }
        side = now;
      }
    },
    { flush: 'sync' },
  );

  /** The workspace a remembered place is in; null where it names none (the views of the device's own workspace). */
  function workspaceOf(path: string): WorkspaceId | null {
    const target = router.resolve(path);
    const projectId = target.params.projectId;
    if (target.name === 'project' && typeof projectId === 'string') {
      return facts.projects()?.find((one) => one.id === projectId)?.workspaceId ?? null;
    }
    const collectionId = target.params.collectionId;
    if (target.name === 'collection' && typeof collectionId === 'string') {
      return facts.collections()?.find((one) => one.id === collectionId)?.workspaceId ?? null;
    }
    return typeof target.query.ws === 'string' ? (target.query.ws as WorkspaceId) : null;
  }

  return {
    placeIn(wanted, workspaceId) {
      const path = places[wanted];
      if (path === null) {
        return null;
      }
      const there =
        workspaceOf(path) ?? (isDeviceView(router.resolve(path).name) ? facts.lastId() : null);
      return there === workspaceId ? path : null;
    },
  };
}
