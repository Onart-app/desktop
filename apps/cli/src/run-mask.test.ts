import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

describe('onart run --init --mask', () => {
  it('runs with no prompt and sends the mask alone: the studio finds the areas in it', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': () => SUBMITTED,
      }),
    );
    const area = ['run', '--project', 'demo', '--init', 'frm_aaaaaaaaaa', '--mask'];

    const masked = await gen([...area, 'ast_0000000002'], { ONART_URL: url });
    const alone = await gen(['run', '--project', 'demo', '--mask', 'ast_0000000002'], {
      ONART_URL: url,
    });

    expect([masked.exitCode, alone.exitCode]).toEqual([0, 1]);
    expect(inputsOf('/rpc/generate/submit')).toEqual([
      expect.objectContaining({ prompt: '', mask: 'ast_0000000002' }) as unknown,
    ]);
    expect(inputsOf('/rpc/generate/submit')).not.toContainEqual(
      expect.objectContaining({ remove: expect.anything() as unknown }) as unknown,
    );
  });
});
