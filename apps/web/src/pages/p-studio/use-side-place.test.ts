import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

import { useSidePlace } from './use-side-place.ts';

import type { WorkspaceId } from '@onart/contracts';
import type { RouteLocationNormalizedLoaded } from 'vue-router';

const NORMAL = 'wsp_00000000aa' as WorkspaceId;
const OTHER = 'wsp_00000000bb' as WorkspaceId;
const SESSION = 'wsp_00000000ss' as WorkspaceId;
const PROJECTS = [
  { id: 'prj_a', workspaceId: NORMAL },
  { id: 'prj_b', workspaceId: OTHER },
  { id: 'prj_s', workspaceId: SESSION },
] as never;

/** A page of three projects: `prj_s` is the session's. `tab` is the tab's storage: a second page over the same one is a reload. */
async function shown(start = '/p/prj_a?frame=frm_1', tab = new Map<string, string>()) {
  const storage = () =>
    ({
      getItem: (key: string) => tab.get(key) ?? null,
      setItem: (key: string, value: string) => void tab.set(key, value),
    }) as Storage;
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/p/:projectId', name: 'project', component: { render: () => null } },
      { path: '/favorites', name: 'favorites', component: { render: () => null } },
    ],
  });
  await router.push(start);
  const route = {
    get fullPath() {
      return router.currentRoute.value.fullPath;
    },
  } as RouteLocationNormalizedLoaded;
  const places = useSidePlace(
    router,
    route,
    {
      anonymous: () => router.currentRoute.value.params.projectId === 'prj_s',
      projects: () => PROJECTS,
      collections: () => [],
      lastId: () => NORMAL,
    },
    storage,
  );
  return { router, places, tab };
}

describe('the place of each side', () => {
  it('remembers where the normal side was left, frame and query with it, and gives it back for its workspace only', async () => {
    const { router, places } = await shown();
    await router.push('/p/prj_s');

    expect(places.placeIn('normal', NORMAL)).toBe('/p/prj_a?frame=frm_1');
    expect(places.placeIn('normal', OTHER)).toBeNull();
  });

  it('keeps the session’s own place while it is folded, and a device view of the normal side follows the last workspace', async () => {
    const { router, places } = await shown();
    await router.push('/p/prj_s?frame=frm_s');
    await router.push('/favorites');
    expect(places.placeIn('session', SESSION)).toBe('/p/prj_s?frame=frm_s');
    expect(places.placeIn('normal', NORMAL)).toBe('/p/prj_a?frame=frm_1');

    await router.push('/p/prj_s');
    expect(places.placeIn('normal', NORMAL)).toBe('/favorites');
    expect(places.placeIn('normal', OTHER)).toBeNull();
  });

  it('keeps the normal side’s place over a reload of the window in the session', async () => {
    const { router, tab } = await shown();
    await router.push('/p/prj_s');

    // the window loads again on the session's route: a new page over the same tab
    const reloaded = await shown('/p/prj_s', tab);
    expect(reloaded.places.placeIn('normal', NORMAL)).toBe('/p/prj_a?frame=frm_1');
    expect(reloaded.places.placeIn('session', SESSION)).toBeNull();
  });
});
