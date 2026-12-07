import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const RUN = ['run', '--project', 'demo', '--prompt', 'a coin'];

const ANSWER = { mode: 'edit', width: 1440, height: 736, warnings: [] };

describe('onart size', () => {
  it('asks generate.size for what the options describe, with the project of a ref', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/generate/size': () => ANSWER,
      }),
    );

    const plain = await gen(
      ['size', '--model', 'qwen-image-2.1', '--size', '1024', '--aspect', '16:9'],
      { ONART_URL: url },
    );
    expect(plain.exitCode).toBe(0);
    expect(inputsOf('/rpc/generate/size')[0]).toEqual({
      model: 'qwen-image-2.1',
      mode: 't2i',
      size: 1024,
      aspect: '16:9',
    });

    const edit = await gen(
      [
        'size',
        '--model',
        'qwen-image-2.1',
        '--size',
        '1024',
        '--ref',
        'frm_0123456789',
        '--project',
        'demo',
      ],
      { ONART_URL: url },
    );
    expect(edit.json).toEqual(ANSWER);
    expect(edit.stderr).toMatch(/1440×736 in mode edit/);
    expect(inputsOf('/rpc/generate/size')[1]).toEqual({
      model: 'qwen-image-2.1',
      mode: 'edit',
      size: 1024,
      projectId: PROJECT.id,
      refs: ['frm_0123456789'],
    });

    const file = await gen(['size', '--model', 'qwen-image-2.1', '--ref', 'cat.png'], {
      ONART_URL: url,
    });
    expect(file.exitCode).toBe(1);
    expect(file.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });
});

describe('onart run --size', () => {
  it('sends the area beside the ratio and refuses it with an exact size', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': () => SUBMITTED,
      }),
    );

    const sent = await gen([...RUN, '--aspect', '16:9', '--size', '2048'], { ONART_URL: url });
    expect(sent.exitCode).toBe(0);
    expect(inputsOf('/rpc/generate/submit')).toMatchObject([{ aspect: '16:9', size: 2048 }]);

    const mixed = await gen([...RUN, '--size', '512', '--width', '64', '--height', '64'], {
      ONART_URL: url,
    });
    expect(mixed.exitCode).toBe(1);
    expect(mixed.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(inputsOf('/rpc/generate/submit')).toHaveLength(1);
  });
});

describe('onart size with --init and --mask', () => {
  it('reports the area-edit mode a run with them takes, and sends no mask', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/generate/size': () => ANSWER,
      }),
    );
    const area = await gen(
      [
        'size',
        '--model',
        'qwen-image-2.1',
        '--init',
        'frm_0123456789',
        '--mask',
        'frm_9876543210',
        '--project',
        'demo',
      ],
      { ONART_URL: url },
    );
    expect(area.exitCode).toBe(0);
    expect(inputsOf('/rpc/generate/size')[0]).toEqual({
      model: 'qwen-image-2.1',
      mode: 'inpaint',
      projectId: PROJECT.id,
      init: 'frm_0123456789',
    });
  });
});

describe('onart size takes --project with an image id', () => {
  it('refuses an image id with no project, naming --project before any call', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/generate/size': () => ANSWER,
      }),
    );

    const size = await gen(['size', '--model', 'qwen-image-2.1', '--ref', 'frm_0123456789'], {
      ONART_URL: url,
    });

    expect(size.exitCode).toBe(1);
    expect(size.json).toMatchObject({
      error: { code: 'INVALID_INPUT', message: expect.stringContaining('--project') as unknown },
    });
    expect(inputsOf('/rpc/generate/size')).toHaveLength(0);
  });
});
