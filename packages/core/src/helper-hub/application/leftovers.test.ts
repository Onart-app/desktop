import { describe, expect, it } from 'vitest';

import { makeMemoryPartFiles } from '../../testing/index.ts';
import { HELPER_KIND_TABLE } from '../domain/kinds.ts';
import { makeHelperLeftovers } from './leftovers.ts';

import type { HelperEntry } from '../domain/entry.ts';
import type { HelperOrigin } from './ports.ts';
import type { HelperReason } from '@onart/contracts';

const ROOT = 'E:/Models';

/** A catalog row of an upscaler: one the studio downloads (a fetch, no reason) unless `fetchable` is false or a reason is given. */
interface Listed {
  readonly file: string;
  readonly fetchable?: boolean;
  readonly reason?: HelperReason;
}

const entryOf = ({ file, fetchable = true }: Listed): HelperEntry => ({
  kind: 'upscaler',
  file,
  name: file,
  source: 'openmodeldb',
  tags: [],
  ...(fetchable ? { fetch: { url: `https://example.test/${file}`, bytes: 10 } } : {}),
});

const catalogOf = (listed: readonly Listed[]) => ({
  snapshot: () =>
    Promise.resolve({
      rows: listed.map((one) => ({
        id: `upscaler:${one.file}`,
        ...(one.reason === undefined ? {} : { reason: one.reason }),
      })),
      entries: new Map(listed.map((one) => [`upscaler:${one.file}`, entryOf(one)])),
    }),
});

const origin = (kind: HelperOrigin['kind'], file: string): HelperOrigin => ({
  sha256: 'c'.repeat(64),
  kind,
  folder: HELPER_KIND_TABLE[kind].folder,
  file,
  bytes: 10,
  source: 'openmodeldb',
  url: 'https://example.test/x',
});

const setup = (listed: Listed[], origins: HelperOrigin[]) => {
  const parts = makeMemoryPartFiles();
  const leftovers = makeHelperLeftovers({
    catalog: catalogOf(listed),
    origins: { all: () => origins },
    parts,
    root: () => ROOT,
  });
  return { parts, leftovers };
};

describe('helper leftovers', () => {
  it('list and delete only a `.part` where a download of the studio would write; any other stays untouched', async () => {
    const { parts, leftovers } = setup(
      [
        { file: 'remacri.pth' }, // a first failure: no origin yet, its `.part` is still the studio's
        { file: 'nofetch.pth', fetchable: false },
        { file: 'drive.pth', reason: 'no-direct-file' },
      ],
      [origin('cutout', 'sub/ckpt_base.pth')],
    );
    parts.put(ROOT, 'upscale_models/remacri.pth', 40);
    parts.put(ROOT, 'background_removal/sub/ckpt_base.pth', 25);
    parts.put(ROOT, 'upscale_models/nofetch.pth', 30); // the studio has nothing to fetch it from
    parts.put(ROOT, 'upscale_models/drive.pth', 35); // a row the studio refuses to download
    parts.put(ROOT, 'upscale_models/stranger.pth', 50); // somebody else's download

    expect(await leftovers.list()).toEqual([
      { catalog: 'helpers', id: 'upscaler:remacri.pth', name: 'remacri.pth', received: 40 },
      {
        catalog: 'helpers',
        id: 'cutout:sub/ckpt_base.pth',
        name: 'sub/ckpt_base.pth',
        received: 25,
      },
    ]);

    expect(await leftovers.remove('cutout:sub/ckpt_base.pth')).toBe(25);
    await expect(leftovers.remove('upscaler:stranger.pth')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(leftovers.remove('upscaler:nofetch.pth')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(leftovers.remove('upscaler:drive.pth')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(parts.removed).toEqual([`${ROOT}|background_removal/sub/ckpt_base.pth`]);
  });

  it('refuses the delete when the check before it throws, and leaves an empty `.part` out of the list', async () => {
    const { parts, leftovers } = setup([{ file: 'remacri.pth' }], []);
    parts.put(ROOT, 'upscale_models/remacri.pth', 0);
    expect(await leftovers.list()).toEqual([]);

    parts.put(ROOT, 'upscale_models/remacri.pth', 10);
    await expect(
      leftovers.remove('upscaler:remacri.pth', () => {
        throw new Error('queued');
      }),
    ).rejects.toThrow('queued');
    expect(parts.removed).toEqual([]);
  });
});
