import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { PROJECT } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

describe('onart project show', () => {
  it('shows what a delete for good of a project would take, as the window’s question counts it', async () => {
    const counts = { frames: 4, refs: 2, texts: 3 };
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/projects/contents': () => counts,
      }),
    );

    const shown = await gen(['project', 'show', 'demo'], { ONART_URL: url });

    expect(shown.json).toEqual({ id: PROJECT.id, slug: 'demo', name: PROJECT.name, ...counts });
    expect(inputsOf('/rpc/projects/contents')).toEqual([{ id: PROJECT.id }]);
    expect((await gen(['project', 'show', 'nope'], { ONART_URL: url })).exitCode).toBe(1);
    expect(inputsOf('/rpc/projects/contents')).toHaveLength(1);
  });
});
