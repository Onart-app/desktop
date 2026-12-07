import { useQueryClient } from '@tanstack/vue-query';
import { onBeforeUnmount, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { isAnonymous, useWorkspaceStore } from '../entities/workspace/index.ts';
import { useSettingsNav } from '../features/settings-nav/index.ts';
import {
  createDoor,
  createWindowActions,
  sceneOf,
  startFrontLog,
  useWindowDoor,
} from '../features/window-door/index.ts';
import { sectionTarget } from '../entities/local-models/index.ts';
import { visibleSections } from '../pages/p-settings/index.ts';
import { useStudioApi } from '../shared/api/index.ts';
import { isLoopbackHost } from '../shared/lib/index.ts';

import type { SceneLists } from '../features/window-door/index.ts';
import type { FrameId } from '@onart/contracts';

/** A route parameter as text, or null. */
const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** How many frames are read at once when a command names many. */
const READ_AT_ONCE = 8;

/**
 * The lists the scene is read from and the scene made of them and the route. The lists are read from the query cache the studio
 * page fills, at the moment of a command: the door asks for nothing of its own, so a page with no lists (the showcase) is `busy`.
 */
function useScene() {
  const route = useRoute();
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const workspaceStore = useWorkspaceStore();
  const lists = (): SceneLists => ({
    workspaces: queryClient.getQueryData(orpc.workspaces.list.key({ type: 'query' })),
    projects: queryClient.getQueryData(orpc.projects.list.key({ type: 'query' })),
    collections: queryClient.getQueryData(orpc.collections.list.key({ input: {}, type: 'query' })),
  });
  const scene = () =>
    sceneOf(
      {
        name: String(route.name),
        projectId: textOf(route.params.projectId),
        collectionId: textOf(route.params.collectionId),
        query: route.query,
      },
      lists(),
      workspaceStore.lastId,
    );
  return { lists, scene };
}

/**
 * Whether an agent may name frames: each can be read and its project is not in the anonymous session (a frame is read through the
 * SPA's own query, so the viewer opens it from the cache).
 */
function useFrameAccess(lists: () => SceneLists) {
  const { orpc } = useStudioApi();
  const queryClient = useQueryClient();

  async function readable(id: FrameId): Promise<boolean> {
    try {
      const frame = await queryClient.query(orpc.frames.get.queryOptions({ input: { id } }));
      const { projects, workspaces } = lists();
      const owner = projects?.find((one) => one.id === frame.projectId)?.workspaceId;
      const home = workspaces?.find((one) => one.id === owner);
      return home !== undefined && !isAnonymous(home);
    } catch {
      // a frame the studio cannot read is not one the agent may name
      return false;
    }
  }

  return async (ids: readonly FrameId[]): Promise<boolean> => {
    const unique = [...new Set(ids)];
    for (let at = 0; at < unique.length; at += READ_AT_ONCE) {
      const read = await Promise.all(unique.slice(at, at + READ_AT_ONCE).map(readable));
      if (read.includes(false)) {
        return false;
      }
    }
    return true;
  };
}

/**
 * The page's door for an agent's commands: the root calls it once. It binds the gate (`features/window-door`) to the
 * event stream, builds the actions from the SPA's own doors (the router, the settings window's opener, the parameters panel's seat)
 * and, on the PC's own window, starts the front's log. Nothing is drawn.
 */
export function useWindowDoorWiring(): void {
  const router = useRouter();
  const { client } = useStudioApi();
  const settings = useSettingsNav();
  const door = useWindowDoor();
  const { lists, scene } = useScene();
  const onPc = (): boolean => isLoopbackHost(window.location.hostname);

  const actions = createWindowActions({
    router,
    scene,
    lists,
    openSettings: (id) => {
      // an old catalog id or a type id is «Локальні моделі» at that type (`sectionTarget`)
      const asked = sectionTarget(id).section;
      if (!visibleSections().some((section) => section.id === asked)) {
        return false;
      }
      settings.open('other', id);
      return true;
    },
    fill: () => door.panel?.fill ?? null,
    panel: () => door.panel?.summary() ?? null,
    reload: () => {
      window.location.reload();
    },
  });
  const gate = createDoor({
    onPc,
    busy: () => scene().busy,
    now: () => Date.now(),
    run: actions.run,
    allowed: useFrameAccess(lists),
    reply: async (id, result) => {
      await client.ui.reply({ id, ...result });
    },
  });

  let unbind: (() => void) | undefined;
  let stopLog: (() => void) | undefined;
  onMounted(() => {
    unbind = door.bind(gate);
    if (onPc()) {
      stopLog = startFrontLog({
        busy: () => scene().anonymous,
        unsure: () => scene().busy && !scene().anonymous,
        send: (lines) => client.ui.log({ lines }),
      });
    }
  });
  onBeforeUnmount(() => {
    unbind?.();
    stopLog?.();
  });
}
