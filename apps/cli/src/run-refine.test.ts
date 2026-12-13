import { ModelInfoSchema, pathPairFromWindows } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import {
  FRAME,
  PROFILE_MODEL,
  PROJECT,
  promptTexts,
  SUBMITTED,
  THREAD,
} from './testing/fixtures.ts';

afterEach(stopFakeStudio);

const MASK = 'ast_0000000002';

const model = ModelInfoSchema.parse({
  ...PROFILE_MODEL,
  modes: [
    ...PROFILE_MODEL.modes,
    { name: 'img2img', label: 'I2I', inputs: { refs: null, init: true, mask: false } },
  ],
  profiles: [
    ...PROFILE_MODEL.profiles,
    { name: 'detail', label: 'Detail', longSide: 2048, steps: 30, cfg: 1, cfgWithNegative: 2 },
  ],
});

/** A studio whose `prompt.detail` never answers (`silent`): that call ends only by its bound. */
const refineStudio = (silent: boolean) => {
  const routes = studioRoutes({
    '/rpc/frames/get': () => FRAME,
    '/rpc/projects/list': () => [PROJECT],
    // the detail kind's switch is on, as the studio ships it: the assistant is asked
    '/rpc/settings/prompts': () => promptTexts(),
    '/rpc/models/list': () => [model],
    '/rpc/generate/submit': () => SUBMITTED,
  });
  return fakeStudio((request, response) => {
    if (!silent || request.url !== '/rpc/prompt/detail') {
      routes(request, response);
    }
  });
};

describe('onart run --refine with a mask, on an assistant that does not answer', () => {
  /** A second of `--wait-timeout` lasts a millisecond. */
  const refine = async (waitTimeout: string) =>
    gen(
      ['run', '--refine', FRAME.id, '--mask', MASK, '--wait-timeout', waitTimeout],
      { ONART_URL: await refineStudio(true) },
      undefined,
      { secondMs: 1 },
    );

  it('ends exit 3 saying nothing was queued, and submits nothing', async () => {
    const run = await refine('1');

    expect(run.exitCode).toBe(3);
    expect(run.json).toMatchObject({
      error: {
        code: 'WAIT_TIMED_OUT',
        message: expect.stringContaining('nothing was queued') as unknown,
      },
    });
    expect(inputsOf('/rpc/generate/submit')).toEqual([]);
  });

  it('bounds the area prompts by the run’s --wait-timeout', async () => {
    const run = await refine('150');

    expect(run.json).toMatchObject({ error: { details: { timeoutMs: 150 } } });
  });
});

describe('onart run --refine options', () => {
  it('refuses before any call every option it does not read, naming it', async () => {
    const url = await refineStudio(false);
    const refused = [
      ['--project', 'demo'],
      ['--thread', 'main'],
      ['--seed', '7'],
      ['--count', '2'],
      ['--size', '512'],
      ['--aspect', '1:1'],
      ['--width', '512'],
      ['--steps', '10'],
      ['--cfg', '2'],
      ['--sampler', 'euler'],
      ['--lora', 'ink'],
      ['--ref', MASK],
      ['--init', MASK],
      ['--strength', '0.5'],
      ['--style', 'soft'],
      ['--param', 'shift=3'],
      ['--profile', 'detail'],
      ['--as-version'],
      ['--transparent'],
      ['--name', 'topic'],
      ['--prompt', 'a coin'],
      ['--model', 'qwen-image-2.1'],
    ];

    for (const option of refused) {
      const run = await gen(['run', '--refine', FRAME.id, ...option], { ONART_URL: url });

      expect([run.exitCode, JSON.stringify(run.json).includes(String(option[0]))]).toEqual([
        1,
        true,
      ]);
    }
    expect(inputsOf('/rpc/frames/get')).toEqual([]);
  });
});

describe('onart run --refine of a frame made with references', () => {
  const REFS = ['frm_0000000071', 'ast_0000000072'];
  const made = { ...FRAME, refs: REFS.map(() => 'e'.repeat(64)) };
  const turn = {
    kind: 'generate',
    id: FRAME.turnId,
    projectId: PROJECT.id,
    threadId: FRAME.threadId,
    author: 'agent:cli',
    createdAt: FRAME.createdAt,
    jobIds: [],
    request: {
      projectId: PROJECT.id,
      threadId: FRAME.threadId,
      model: model.id,
      mode: 'img2img',
      prompt: 'a coin',
      refs: REFS,
    },
  };

  /** A studio whose model takes `max` references in its image-to-image mode (none: it takes none). */
  const refsStudio = (max: number | null) =>
    fakeStudio(
      studioRoutes({
        '/rpc/frames/get': () => made,
        '/rpc/threads/get': () => ({ thread: { ...THREAD, id: FRAME.threadId }, turns: [turn] }),
        '/rpc/models/list': () => [
          {
            ...model,
            modes: model.modes.map((mode) =>
              mode.name === 'img2img'
                ? {
                    ...mode,
                    inputs: { ...mode.inputs, refs: max === null ? null : { min: 0, max } },
                  }
                : mode,
            ),
          },
        ],
        '/rpc/generate/submit': () => ({ ...SUBMITTED, warnings: [] }),
      }),
    );

  it('sends the references to the detail pass', async () => {
    const run = await gen(['run', '--refine', FRAME.id], { ONART_URL: await refsStudio(3) });

    expect(run.exitCode).toBe(0);
    expect(inputsOf('/rpc/generate/submit')).toMatchObject([{ init: FRAME.id, refs: REFS }]);
  });

  it('runs in the mask mode over a mask of the whole frame when the image-to-image mode takes none', async () => {
    const asset = { id: 'ast_0000000099', projectId: PROJECT.id };
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/frames/get': () => made,
        '/rpc/threads/get': () => ({ thread: { ...THREAD, id: FRAME.threadId }, turns: [turn] }),
        '/rpc/models/list': () => [
          {
            ...model,
            modes: [
              ...model.modes,
              {
                name: 'inpaint',
                label: 'Inpaint',
                inputs: { refs: { min: 0, max: 9 }, init: true, mask: true, size: 'init' },
              },
            ],
          },
        ],
        '/rpc/assets/upload': () => ({
          ...asset,
          sha256: 'c'.repeat(64),
          name: 'mask.png',
          format: 'png',
          width: made.width,
          height: made.height,
          path: pathPairFromWindows('E:\\out\\_refs\\mask.png'),
          createdAt: FRAME.createdAt,
        }),
        '/rpc/generate/submit': () => ({ ...SUBMITTED, warnings: [] }),
      }),
    );

    const run = await gen(['run', '--refine', FRAME.id], { ONART_URL: url });

    expect(run.exitCode).toBe(0);
    expect(inputsOf('/rpc/assets/upload')).toMatchObject([
      { projectId: PROJECT.id, files: [{ name: 'mask.png' }] },
    ]);
    expect(inputsOf('/rpc/generate/submit')).toMatchObject([
      { mode: 'inpaint', init: FRAME.id, mask: asset.id, refs: REFS, detail: {} },
    ]);
  });

  it('runs without them on a model that takes none, and the answer says so', async () => {
    const run = await gen(['run', '--refine', FRAME.id], { ONART_URL: await refsStudio(null) });

    expect(inputsOf('/rpc/generate/submit')[0]).not.toHaveProperty('refs');
    expect(run.json).toMatchObject({
      warnings: [expect.stringContaining('takes no references') as unknown],
    });
  });
});
