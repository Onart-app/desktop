import { nextTick, watch } from 'vue';

import { isAnonymous } from '../../entities/workspace/index.ts';

import type { SceneLists } from './scene.ts';
import type { useFrameStore } from '../../entities/frame/index.ts';
import type { FrameId, UiResult, UiShow, WorkspaceId } from '@onart/contracts';
import type { RouteLocationRaw, Router } from 'vue-router';

/** How long `show --select` waits for the frames to be in the gallery after the page moved (ms). */
const SELECT_WAIT_MS = 2000;

/** The answer of a command the window could not do. */
export const failed = (reason: NonNullable<UiResult['reason']>, why: string): UiResult => ({
  done: false,
  reason,
  result: { why },
});

/** Where a `show` goes: a named route with its params, or the current page. */
export interface Place {
  name?: string;
  params?: Record<string, string>;
  workspace?: WorkspaceId;
}

/** The thing a `show` names that the lists do not have, in words; undefined when every id is known. */
function unknownName(show: UiShow, lists: SceneLists): string | undefined {
  const named = [
    ['project', show.project, lists.projects],
    ['collection', show.collection, lists.collections],
    ['workspace', show.workspace, lists.workspaces],
  ] as const;
  const missing = named.find(
    ([, id, known]) => id !== undefined && !known?.some((one) => one.id === id),
  );
  return missing === undefined ? undefined : `no ${missing[0]} ${missing[1] ?? ''}`;
}

/** The workspace `home` a `show` lands in, if it is one an agent may be shown: not the anonymous session's, and the one named. */
function checkedHome(home: WorkspaceId, show: UiShow, lists: SceneLists): WorkspaceId | UiResult {
  const owner = lists.workspaces?.find((one) => one.id === home);
  return owner === undefined || isAnonymous(owner) || (show.workspace ?? home) !== home
    ? failed('not-found', 'that is not in the workspace named')
    : home;
}

/** The workspace a `show` lands in: the one of its project or collection, else the one named; undefined when it names none. */
function homeOf(show: UiShow, lists: SceneLists): WorkspaceId | undefined | UiResult {
  const project = lists.projects?.find((one) => one.id === show.project);
  const collection = lists.collections?.find((one) => one.id === show.collection);
  if (project !== undefined && collection !== undefined) {
    return failed('refused', 'a project and a collection are two views: name one');
  }
  const home = project?.workspaceId ?? collection?.workspaceId ?? show.workspace;
  return home === undefined ? undefined : checkedHome(home, show, lists);
}

/**
 * The page a `show` names, judged against the lists: each id must exist, belong together and be no anonymous session's. A result
 * (never a place) when it cannot be shown.
 */
export function placeOf(show: UiShow, lists: SceneLists): Place | UiResult {
  const unknown = unknownName(show, lists);
  if (unknown !== undefined) {
    return failed('not-found', unknown);
  }
  const home = homeOf(show, lists);
  if (home === undefined) {
    return {};
  }
  if (typeof home === 'object') {
    return home;
  }
  if (show.project !== undefined) {
    return { name: 'project', params: { projectId: show.project }, workspace: home };
  }
  return show.collection === undefined
    ? { name: 'studio', workspace: home }
    : { name: 'collection', params: { collectionId: show.collection }, workspace: home };
}

/** Waits until `ready()` holds, re-judged when `source` changes, or `ms` pass. */
function until(source: () => unknown, ready: () => boolean, ms: number): Promise<void> {
  if (ready()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const stop = watch(source, () => {
      if (ready()) {
        clearTimeout(timer);
        stop();
        resolve();
      }
    });
    const timer = setTimeout(() => {
      stop();
      resolve();
    }, ms);
  });
}

/** The viewer or comparison a `show` opens, as route query keys. */
function viewerQuery(asked: UiShow): Record<string, string> {
  if (asked.compare !== undefined) {
    return { frame: asked.compare[0], vs: asked.compare[1] };
  }
  return asked.frame === undefined ? {} : { frame: asked.frame };
}

/**
 * Moves the route to `place` with the viewer or comparison `asked` names (a bare viewer keeps the page and what is open over it). The
 * route is the studio page's own state, so the page follows as it does for a link.
 */
export async function go(router: Router, place: Place, asked: UiShow): Promise<void> {
  const opens = viewerQuery(asked);
  if (place.name === undefined && Object.keys(opens).length === 0) {
    return;
  }
  const kept = Object.fromEntries(
    Object.entries(router.currentRoute.value.query).filter(
      ([key]) => !['frame', 'vs', 'info'].includes(key),
    ),
  );
  const location: RouteLocationRaw =
    place.name === undefined
      ? { query: { ...kept, ...opens } }
      : {
          name: place.name,
          ...(place.params === undefined ? {} : { params: place.params }),
          query: opens,
        };
  await router.push(location);
}

/**
 * The gallery's selection of `ids`, scrolled to the first (the gallery's own `show` intent), once the frames are in the page. The
 * answer lists what is selected and what was not in this view.
 */
export async function selectFrames(
  frames: ReturnType<typeof useFrameStore>,
  ids: readonly FrameId[],
): Promise<UiResult> {
  if (ids.length === 0) {
    frames.clear();
    return { done: true, result: { selected: [] } };
  }
  const here = (): FrameId[] => ids.filter((id) => frames.order.includes(id));
  await until(
    () => frames.order,
    () => here().length === ids.length,
    SELECT_WAIT_MS,
  );
  const present = here();
  const [head] = present;
  if (head === undefined) {
    return failed('not-found', 'none of those frames is in this view');
  }
  frames.emit({ kind: 'show', id: head });
  await nextTick();
  frames.select(present);
  return {
    done: true,
    result: { selected: present, missing: ids.filter((id) => !present.includes(id)) },
  };
}
