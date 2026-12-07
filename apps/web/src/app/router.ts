import { createRouter } from 'vue-router';

import { SETTINGS_ROUTE } from '../features/settings-nav/index.ts';
import { PGuard } from '../pages/p-guard/index.ts';
import { PKit } from '../pages/p-kit/index.ts';
import { visibleSections } from '../pages/p-settings/index.ts';
import { PStudio } from '../pages/p-studio/index.ts';
import { GUARD_PATH, GUARD_ROUTE } from '../shared/lib/index.ts';

import type { RouteLocationGeneric, RouteMeta, Router, RouterHistory } from 'vue-router';

/** The route meta of a page that draws the top bar and makes what lies under it inert itself while a modal is open. */
const WITH_BAR = { topBar: true };

/**
 * Whether the page of `route` owns a top bar. Under a modal the app root makes every other page inert as a whole; a page with a bar
 * is the exception, because the bar must stay live (it inerts its own content below the bar, `underModal`).
 */
export function pageHasTopBar(route: { meta: RouteMeta }): boolean {
  return route.meta.topBar === true;
}

/**
 * The SPA's routes over `history` (`createWebHashHistory('/app/')` in the browser, so a page is
 * `/app/#/kit`, a memory history in tests). The studio page answers `/` (it picks a project),
 * `/p/<projectId>` (a project), `/favorites` («Обране»; the old `/liked` and `/starred` redirect to it), `/c/<collectionId>` (a collection) and `/trash` («Кошик»); `/kit` is the component showcase
 * `/guard` is the password page of another device; settings is a modal over any page at `?settings=<section>`, not a route. The
 * old links `/settings` and `/settings/<section>` redirect to it on the studio page; that redirect route is registered only
 * while there is a section to show (`hasSettings`, by default the sections of `pages/p-settings`), so
 * with none the gear is not drawn either; unknown paths go to the studio page.
 */
export function createStudioRouter(
  history: RouterHistory,
  hasSettings = visibleSections().length > 0,
): Router {
  return createRouter({
    history,
    routes: [
      { path: '/', name: 'studio', component: PStudio, meta: WITH_BAR },
      { path: '/p/:projectId', name: 'project', component: PStudio, meta: WITH_BAR },
      { path: '/favorites', name: 'favorites', component: PStudio, meta: WITH_BAR },
      // the old «Усе вибране» and «Усе вподобане» links: kept, for links the user may still hold (a bookmark, a note)
      { path: '/starred', redirect: { name: 'favorites' } },
      { path: '/liked', redirect: { name: 'favorites' } },
      // a collection's view: its frames, of every project of its workspace
      { path: '/c/:collectionId', name: 'collection', component: PStudio, meta: WITH_BAR },
      { path: '/trash', name: 'trash', component: PStudio, meta: WITH_BAR },
      { path: '/kit', name: 'kit', component: PKit },
      // the password for other devices: a device the studio holds at the door is sent here
      { path: GUARD_PATH, name: GUARD_ROUTE, component: PGuard },
      ...(hasSettings
        ? [
            {
              path: '/settings/:section?',
              name: SETTINGS_ROUTE,
              redirect: (to: RouteLocationGeneric) => ({
                path: '/',
                query: { settings: typeof to.params.section === 'string' ? to.params.section : '' },
              }),
            },
          ]
        : []),
      { path: '/:pathMatch(.*)*', redirect: { name: 'studio' } },
    ],
  });
}
