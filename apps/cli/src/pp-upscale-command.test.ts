import { afterEach, describe, expect, it } from 'vitest';

import {
  fakeStudio,
  gen,
  inputsOf,
  seen,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { FRAME, SUBMITTED } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

describe('onart pp cutout', () => {
  it('submits the cut-out with the helper row it is given, a nobg model in a repo folder as any other', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/postprocess/run': () => SUBMITTED }));

    const { exitCode } = await gen(
      ['pp', 'cutout', FRAME.id, '--helper', 'cutout:hf/feyninc/FeyNobg/model.safetensors'],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/postprocess/run')).toEqual([
      {
        frameId: FRAME.id,
        kind: 'cutout',
        author: 'agent:cli',
        helper: 'cutout:hf/feyninc/FeyNobg/model.safetensors',
      },
    ]);
  });
});

describe('onart pp upscale', () => {
  it('sends its size, the helper row and the degrid, and refuses a missing or a double size before calling the studio', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/postprocess/run': () => SUBMITTED }));

    const { exitCode } = await gen(
      [
        'pp',
        'upscale',
        FRAME.id,
        '--scale',
        '2',
        '--helper',
        'upscaler:RealESRGAN_x4plus.pth',
        '--degrid',
        'off',
      ],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/postprocess/run')).toEqual([
      {
        frameId: FRAME.id,
        kind: 'upscale',
        author: 'agent:cli',
        upscale: { scale: 2 },
        helper: 'upscaler:RealESRGAN_x4plus.pth',
        degrid: 'off',
      },
    ]);
    const calls = seen.length;
    for (const argv of [
      ['pp', 'upscale', FRAME.id],
      ['pp', 'upscale', FRAME.id, '--scale', '2', '--long-side', '4096'],
      ['pp', '2048', FRAME.id, '--scale', '2'],
    ]) {
      const refused = await gen(argv, { ONART_URL: url });
      expect(refused.exitCode).toBe(1);
      expect(refused.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    }
    expect(seen).toHaveLength(calls);
  });
});
