import { afterEach, describe, expect, it } from 'vitest';

import {
  fakeStudio,
  gen,
  genShort,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const row = (state: object, extra: object = {}) => ({
  id: 'cutout:birefnet.safetensors',
  kind: 'cutout',
  name: 'BiRefNet',
  file: 'birefnet.safetensors',
  runner: 'birefnet',
  tags: [],
  source: 'huggingface',
  provider: 'huggingface',
  state,
  crown: false,
  advised: false,
  removable: false,
  ...extra,
});

const PAGE = {
  fetch: { state: 'fresh' },
  items: [
    row({ state: 'missing' }),
    row(
      { state: 'missing' },
      {
        id: 'upscaler:4x_Former.pth',
        kind: 'upscaler',
        file: '4x_Former.pth',
        name: '4x Former',
        reason: 'engine-unreadable',
        detail: 'srformer',
      },
    ),
  ],
  total: 2,
  next: null,
  hidden: 0,
};

describe('onart helpers', () => {
  it('sends the filters as one list call, and shortens the answer to the id, the state and the reason', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/helpers/list': () => PAGE }));

    const run = await genShort(
      ['helpers', '--kind', 'cutout', '--narrow', 'bi', '--installed', '--limit', '5'],
      { ONART_URL: url },
    );

    expect(run.exitCode).toBe(0);
    expect(inputsOf('/rpc/helpers/list')).toEqual([
      expect.objectContaining({
        filters: { kind: ['cutout'] },
        narrow: 'bi',
        installed: true,
        limit: 5,
      }),
    ]);
    expect(run.json).toMatchObject({
      total: 2,
      helpers: [
        { id: 'cutout:birefnet.safetensors', state: 'missing' },
        { id: 'upscaler:4x_Former.pth', reason: 'engine-unreadable' },
      ],
    });
  });

  it('asks for the decoders that fit an installed model with --for, and shows each decoder’s fit as model ids', async () => {
    const decoder = row(
      { state: 'missing' },
      {
        id: 'preview-decoder:taesdxl_decoder.pth',
        kind: 'preview-decoder',
        file: 'taesdxl_decoder.pth',
        runner: 'previewer',
        fits: [{ id: 'sdxl-base', name: 'SDXL base' }],
        family: 'SDXL',
      },
    );
    const url = await fakeStudio(
      studioRoutes({ '/rpc/helpers/list': () => ({ ...PAGE, items: [decoder], total: 1 }) }),
    );

    const run = await genShort(['helpers', '--kind', 'preview-decoder', '--for', 'sdxl-base'], {
      ONART_URL: url,
    });

    expect(inputsOf('/rpc/helpers/list')).toEqual([
      expect.objectContaining({ filters: { kind: ['preview-decoder'], for: ['sdxl-base'] } }),
    ]);
    expect(run.json).toMatchObject({
      helpers: [{ id: 'preview-decoder:taesdxl_decoder.pth', fits: ['sdxl-base'], family: 'SDXL' }],
    });
  });

  it('refuses an unknown kind before any call', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/helpers/list': () => PAGE }));
    const run = await gen(['helpers', '--kind', 'vae'], { ONART_URL: url });
    expect(run.exitCode).toBe(1);
    expect(inputsOf('/rpc/helpers/list')).toEqual([]);
  });

  it('downloads a row by its id and, with --wait, follows it until the file is here', async () => {
    let polls = 0;
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/helpers/download': () => ({ row: row({ state: 'queued' }) }),
        '/rpc/helpers/detail': () => ({
          ...row(
            ++polls < 2 ? { state: 'queued' } : { state: 'present', name: 'birefnet.safetensors' },
          ),
          document: [],
          pictures: [],
          fetch: { state: 'fresh' },
        }),
      }),
    );

    const run = await gen(['helpers', 'download', 'cutout:birefnet.safetensors', '--wait'], {
      ONART_URL: url,
    });

    expect(run.exitCode).toBe(0);
    expect(run.json).toMatchObject({ id: 'cutout:birefnet.safetensors', installed: true });
    expect(inputsOf('/rpc/helpers/download')).toEqual([{ id: 'cutout:birefnet.safetensors' }]);
    expect(polls).toBe(2);

    const bad = await gen(['helpers', 'download', '../x'], { ONART_URL: url });
    expect(bad.exitCode).toBe(1);
    expect(inputsOf('/rpc/helpers/download')).toHaveLength(1);
  });
});
