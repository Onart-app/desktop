import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

import { GUARD_ROUTE } from '../shared/lib/index.ts';
import { sendToGuard } from './access-guard.ts';

const routerAt = async (path: string) => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<i/>' } },
      { path: '/p/:id', component: { template: '<i/>' } },
      { path: '/guard', name: GUARD_ROUTE, component: { template: '<i/>' } },
    ],
  });
  await router.push(path);
  return router;
};

describe('sending the SPA to the guard page', () => {
  it('goes to the guard route and remembers the page it was on', async () => {
    const router = await routerAt('/p/prj_1?frame=frm_2');
    sendToGuard(router);
    await router.isReady();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(router.currentRoute.value.name).toBe(GUARD_ROUTE);
    expect(router.currentRoute.value.query.to).toBe('/p/prj_1?frame=frm_2');
  });

  it('does nothing on the guard route itself, so many refused calls at once change nothing', async () => {
    const router = await routerAt('/guard?to=%2Ftrash');
    sendToGuard(router);
    sendToGuard(router);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(router.currentRoute.value.fullPath).toBe('/guard?to=%2Ftrash');
  });
});
