import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const studio = (extra: Record<string, () => unknown> = {}) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      ...extra,
    }),
  );

const RUN = ['run', '--project', 'demo', '--prompt', 'a coin'];

describe('onart run --image', () => {
  it('--image <name>=<file or id> fills a named input: a file is imported once, an id is used as it is, and a bad spec queues nothing', async () => {
    const asset = {
      id: 'ast_0123456789',
      projectId: PROJECT.id,
      sha256: 'b'.repeat(64),
      name: 'pose.png',
      format: 'png',
      width: 8,
      height: 8,
      path: { win: 'E:\\out\\_refs\\x.png', wsl: '/mnt/e/out/_refs/x.png' },
      createdAt: '2026-10-16T10:00:00.000Z',
    };
    const url = await studio({ '/rpc/assets/import': () => asset });

    const { exitCode } = await gen(
      [
        ...RUN,
        '--mode',
        'guided',
        '--image',
        'control=E:\\pics\\pose.png',
        '--image',
        'style=frm_aaaaaaaaaa',
      ],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/assets/import')).toEqual([
      { projectId: PROJECT.id, path: 'E:\\pics\\pose.png' },
    ]);
    expect(inputsOf('/rpc/generate/submit')).toEqual([
      expect.objectContaining({
        mode: 'guided',
        images: { control: ['ast_0123456789'], style: ['frm_aaaaaaaaaa'] },
      }) as unknown,
    ]);

    const bad = await gen([...RUN, '--image', 'init=frm_aaaaaaaaaa'], { ONART_URL: url });
    expect(bad.exitCode).toBe(1);
    expect(inputsOf('/rpc/generate/submit')).toHaveLength(1);
  });
});
