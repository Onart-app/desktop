import { describe, expect, it } from 'vitest';

import {
  INSPYRENET_FILE,
  INSPYRENET_SHA,
  local,
  NOBG_FILE,
  NOBG_SHA,
  page,
  world,
} from '../testing/catalog-world.ts';

const rowOf = async (w: ReturnType<typeof world>) =>
  (await w.catalog.list(page({ kind: ['cutout'] }))).items.find((one) => one.file === NOBG_FILE);

describe('the seed’s nobg cut-out in the helper catalog', () => {
  it('is listed with its licence, its size and its download, run by its own runner', async () => {
    const w = world();
    expect(await rowOf(w)).toMatchObject({
      name: 'FeyNobg',
      runner: 'nobg',
      license: 'Apache-2.0',
      bytes: 1000,
      advised: true,
      crown: true,
      state: { state: 'missing' },
    });
    expect((await rowOf(w))?.reason).toBeUndefined();
    expect(await w.plan(`cutout:${NOBG_FILE}`)).toMatchObject({
      kind: 'ready',
      files: [{ source: { folder: 'background_removal/hf/o/nobg', sha256: NOBG_SHA } }],
    });
  });

  it('is the cut-out nothing picked runs, with InSPyReNet installed beside it, and a pick of InSPyReNet runs that', async () => {
    const files = [
      local(INSPYRENET_FILE, { kind: 'cutout', bytes: 400, sha256: INSPYRENET_SHA }),
      local(NOBG_FILE, { kind: 'cutout', bytes: 1000, sha256: NOBG_SHA }),
    ];
    const none = world();
    expect(await none.catalog.pickOf('cutout')).toMatchObject({ chosen: false, row: undefined });
    none.folders.files.push(...files);
    expect(await none.catalog.pickOf('cutout')).toMatchObject({
      chosen: false,
      row: { file: NOBG_FILE },
    });

    const picked = world({ cutout: INSPYRENET_FILE, degrid: 'auto' });
    picked.folders.files.push(...files);
    expect(await picked.catalog.pickOf('cutout')).toMatchObject({
      chosen: true,
      row: { file: INSPYRENET_FILE },
    });
  });

  it('reads as unreadable by the engine while the running engine lacks its node', async () => {
    const without = world(undefined, undefined, undefined, (runner) => runner !== 'nobg');
    expect(await rowOf(without)).toMatchObject({
      reason: 'engine-unreadable',
      detail: 'nobg-birefnet',
    });
    await expect(without.plan(`cutout:${NOBG_FILE}`)).rejects.toMatchObject({
      details: { reason: 'engine-unreadable' },
    });
  });
});
