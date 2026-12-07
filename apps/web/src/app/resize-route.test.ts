import { describe, expect, it } from 'vitest';

import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { openProjects, useProjectsHarness } from './projects-harness.ts';
import { setWidth } from './settings-harness.ts';

useProjectsHarness();

describe('a resize never changes the route', () => {
  // Not reproduced: through every breakpoint, with a project, «Усе вподобане» and «Кошик» open, the route stays. The
  // test keeps that so a change that makes a layout switch navigate is seen.
  it.each([
    ['a project', (id: string) => `/p/${id}`],
    ['«Усе вподобане»', () => '/liked'],
    ['«Кошик»', () => '/trash'],
  ])('keeps %s open across the breakpoints, down and up', async (_, path) => {
    setWidth(1400);
    const { router } = await openProjects(fakeProjectsStudio(), path);
    const before = router.currentRoute.value.fullPath;
    for (const width of [1100, 1000, 900, 899, 800, 700, 400, 700, 900, 1000, 1400]) {
      setWidth(width);
      await until(() => {
        expect(router.currentRoute.value.fullPath).toBe(before);
      });
    }
  });
});
