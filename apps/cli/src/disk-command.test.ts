import { afterEach, describe, expect, it } from 'vitest';

import {
  appError,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';

afterEach(stopFakeStudio);

const AT = '2026-11-16T10:00:00.000Z';

const place = (kind: string, path: string, bytes: number, over: Record<string, unknown> = {}) => ({
  key: `${kind}:${path.toLowerCase()}`,
  kind,
  label: path.split('\\').at(-1),
  path,
  drive: 'E:',
  readOnly: false,
  owner: 'studio',
  bytes,
  files: 3,
  state: 'counted',
  measuredAt: AT,
  ...over,
});

const USAGE = {
  measuredAt: AT,
  counting: false,
  kinds: [
    { kind: 'lora', bytes: 300, readOnlyBytes: 0, counting: false },
    { kind: 'trash', bytes: 70, readOnlyBytes: 0, counting: false },
  ],
  drives: [{ drive: 'E:', totalBytes: 2_000, freeBytes: 900, onartBytes: 370, counting: false }],
  places: [place('lora', 'E:\\Models\\loras', 300), place('trash', 'E:\\Gallery\\_trash', 70)],
  items: [
    {
      key: 'trash:e:\\gallery\\_trash',
      kind: 'trash',
      label: '_trash',
      place: 'trash:e:\\gallery\\_trash',
      folder: '_trash',
      drive: 'E:',
      path: 'E:\\Gallery\\_trash',
      bytes: 70,
      owner: 'studio',
      usedBy: [],
      lock: 'trash',
    },
  ],
};

describe('onart disk', () => {
  it('prints what takes the disk as one object, each kind with its places and each drive with its room', async () => {
    const url = await fakeStudio(studioRoutes({ '/rpc/storage/usage': () => USAGE }));

    const { exitCode, json } = await gen(['disk'], { ONART_URL: url });

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({
      measuredAt: AT,
      counting: false,
      kinds: [
        { kind: 'lora', bytes: 300, places: [{ path: 'E:\\Models\\loras', drive: 'E:' }] },
        { kind: 'trash', bytes: 70, places: [{ path: 'E:\\Gallery\\_trash' }] },
      ],
      drives: [{ drive: 'E:', totalBytes: 2_000, freeBytes: 900, onartBytes: 370 }],
      items: [{ kind: 'trash', bytes: 70, lock: 'trash' }],
    });
    expect(inputsOf('/rpc/storage/usage')).toHaveLength(1);
  });

  it('passes the studio’s refusal on with its exit code', async () => {
    const url = await fakeStudio(
      studioRoutes({ '/rpc/storage/usage': () => appError('FORBIDDEN', 403, 'not for you') }),
    );

    const { exitCode, json } = await gen(['disk'], { ONART_URL: url });

    expect(exitCode).toBe(1);
    expect(json).toMatchObject({ error: { code: 'FORBIDDEN' } });
  });
});
