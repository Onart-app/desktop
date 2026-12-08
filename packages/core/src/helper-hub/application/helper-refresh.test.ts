import { describe, expect, it } from 'vitest';

import { page, quickRetryWorld } from '../testing/catalog-world.ts';

describe('the helper catalog after a list went offline', () => {
  it('reads the list again on the first answer after the retry pause, not a minute later', async () => {
    const { catalog, web, clock, started, nextRefresh } = quickRetryWorld();
    web.down = true;
    const failed = nextRefresh();
    await catalog.list(page({ kind: ['upscaler'] }));
    await failed;
    web.down = false;
    await catalog.list(page({ kind: ['upscaler'] }));
    expect(started.refreshes).toBe(1); // inside the pause nothing is read again
    clock.set('2026-01-01T00:00:02Z');
    const recovered = nextRefresh();
    await catalog.list(page({ kind: ['upscaler'] }));
    await recovered;
    expect(started.refreshes).toBe(2);
    const listed = await catalog.list(page({ kind: ['upscaler'] }));
    expect(listed.items.map((row) => row.name)).toContain('4x Good');
  });
});
