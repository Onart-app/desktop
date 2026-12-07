import { ModelInfoSchema } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { FRAME, PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

/** A built catalog entry as `models.list` describes it: modes from its graph's anchors, `refs` where its encoder has picture slots. */
const entry = (id: string, refs: number) =>
  ModelInfoSchema.parse({
    id,
    name: id,
    engine: 'comfy',
    modes: [
      { name: 't2i', label: 'T', inputs: { refs: null, init: false, mask: false } },
      {
        name: 'img2img',
        label: 'I',
        inputs: { refs: null, init: true, mask: false, strength: 0.65 },
      },
      {
        name: 'inpaint',
        label: 'P',
        inputs: {
          refs: refs > 1 ? { min: 0, max: refs - 1 } : null,
          init: true,
          mask: true,
          size: 'init',
        },
      },
      ...(refs === 0
        ? []
        : [
            {
              name: 'ref',
              label: 'R',
              inputs: { refs: { min: 1, max: refs }, init: false, mask: false },
            },
            {
              name: 'edit',
              label: 'E',
              inputs: { refs: { min: 1, max: refs }, init: false, mask: false, size: 'firstRef' },
            },
          ]),
    ],
    profiles: [
      {
        name: 'standard',
        label: 'M',
        longSide: 1024,
        steps: 25,
        cfg: 1,
        cfgWithNegative: 3,
        default: true,
      },
    ],
    aspects: ['1:1'],
    steps: { min: 1, max: 60 },
    cfg: { min: 1, max: 8, step: 0.5 },
    samplers: ['euler'],
    schedulers: ['simple'],
    limits: { minSide: 256, maxSide: 2048 },
    supports: { loras: false, negative: false, transparent: false },
  });

const studio = () =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/models/list': () => [entry('flux1-dev', 0), entry('qwen-like', 10)],
      '/rpc/frames/get': () => FRAME,
    }),
  );

const run = (url: string, model: string, ...more: string[]) =>
  gen(['run', '--project', 'demo', '--prompt', 'a coin', '--model', model, ...more], {
    ONART_URL: url,
  });

const sent = (): Record<string, unknown> =>
  (inputsOf('/rpc/generate/submit') as Record<string, unknown>[]).at(-1) ?? {};

const A = 'frm_aaaaaaaaaa';
const MASK = 'frm_cccccccccc';

describe('onart run on a built entry', () => {
  it('--init starts from the picture in the model’s image-to-image mode, with --strength as asked', async () => {
    const url = await studio();
    expect((await run(url, 'flux1-dev', '--init', A, '--strength', '0.3')).exitCode).toBe(0);
    expect(sent()).toMatchObject({ mode: 'img2img', init: A, strength: 0.3 });
    expect(sent()).not.toHaveProperty('refs');
  });

  it('--init with --mask repaints the area in the model’s mask mode', async () => {
    const url = await studio();
    expect((await run(url, 'flux1-dev', '--init', A, '--mask', MASK)).exitCode).toBe(0);
    expect(sent()).toMatchObject({ mode: 'inpaint', init: A, mask: MASK });
  });

  it('--init with --mask never falls to image-to-image when the studio’s modes could not be read', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [PROJECT],
        '/rpc/threads/ensure': () => THREAD,
        '/rpc/generate/submit': () => SUBMITTED,
        '/rpc/models/list': () => ({
          status: 500,
          json: { defined: false, code: 'INTERNAL_SERVER_ERROR', status: 500, message: 'late' },
        }),
        '/rpc/frames/get': () => FRAME,
      }),
    );
    expect((await run(url, 'flux1-dev', '--init', A, '--mask', MASK)).exitCode).toBe(0);
    expect(sent()).toMatchObject({ mode: 'inpaint', init: A, mask: MASK });
  });

  it('--ref takes as many references as the model’s mode does, with no cap of the CLI’s own', async () => {
    const url = await studio();
    const refs = Array.from({ length: 10 }, (_, at) => `frm_${String(at).repeat(10)}`);
    const { exitCode } = await run(url, 'qwen-like', ...refs.flatMap((ref) => ['--ref', ref]));
    expect(exitCode).toBe(0);
    expect(sent()).toMatchObject({ mode: 'edit', refs });
  });
});
