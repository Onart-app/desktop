import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  makeFixedClock,
  makeMemoryAssets,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeMemoryProjects,
  makeSequentialIds,
} from '../../testing/index.ts';
import { assertActiveFrame } from './frame-lookup.ts';
import { makeGetFrame, makeListFrames } from './get-frame.ts';
import { makeImportAsset } from './import-asset.ts';
import { makeResolveImages } from './resolve-images.ts';

import type { Frame, Project } from '@onart/contracts';

const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};
const HASH = 'b'.repeat(64);

const frame = (n: number, over: Partial<Frame> = {}): Frame =>
  ({
    id: `frm_000000000${String(n)}`,
    key: String(n).repeat(64),
    imageSha256: 'c'.repeat(64),
    projectId: PROJECT.id,
    threadId: 'thr_aaaaaaaaaa',
    turnId: 'trn_aaaaaaaaaa',
    jobId: 'job_aaaaaaaaaa',
    width: 512,
    height: 640,
    files: {
      image: {
        win: `E:\\out\\t\\t_m_s${String(n)}.png`,
        wsl: `/mnt/e/out/t/t_m_s${String(n)}.png`,
      },
      sidecar: {
        win: `E:\\out\\t\\t_m_s${String(n)}.json`,
        wsl: `/mnt/e/out/t/t_m_s${String(n)}.json`,
      },
    },
    status: 'active',
    ...over,
  }) as Frame;

const setup = () => {
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  const assets = makeMemoryAssets();
  const files = makeMemoryFrameFiles();
  const frames = makeMemoryFrames();
  return {
    assets,
    files,
    frames,
    importAsset: makeImportAsset({
      assets,
      files,
      projects,
      ids: makeSequentialIds(),
      clock: makeFixedClock('2026-10-16T12:00:00.000Z'),
    }),
  };
};

describe('makeImportAsset', () => {
  it('copies the image to .onart/refs by its hash and indexes it', async () => {
    const { importAsset, files, assets } = setup();
    files.addImage('D:\\refs\\Coat.JPG', {
      sha256: HASH,
      format: 'jpeg',
      width: 1000,
      height: 800,
    });

    const asset = await importAsset({ projectId: PROJECT.id, path: 'D:\\refs\\Coat.JPG' });

    expect(asset).toEqual({
      id: 'ast_0000000001',
      projectId: PROJECT.id,
      sha256: HASH,
      name: 'Coat.JPG',
      format: 'jpeg',
      width: 1000,
      height: 800,
      path: {
        win: `E:\\out\\.onart\\refs\\${HASH}.jpg`,
        wsl: `/mnt/e/out/.onart/refs/${HASH}.jpg`,
      },
      createdAt: '2026-10-16T12:00:00.000Z',
    });
    expect(files.disk.has(`E:\\out\\.onart\\refs\\${HASH}.jpg`)).toBe(true);
    expect(files.disk.has('D:\\refs\\Coat.JPG')).toBe(true);
    expect(assets.rows).toEqual([asset]);
  });

  it('answers the same asset for the same bytes under another name', async () => {
    const { importAsset, files, assets } = setup();
    const info = { sha256: HASH, format: 'png', width: 10, height: 10 } as const;
    files.addImage('D:\\a.png', info);
    files.addImage('D:\\copy of a.png', info);

    const first = await importAsset({ projectId: PROJECT.id, path: 'D:\\a.png' });
    const second = await importAsset({ projectId: PROJECT.id, path: 'D:\\copy of a.png' });

    expect(second).toEqual(first);
    expect(assets.rows).toHaveLength(1);
  });

  it('answers the same asset for two overlapping imports of the same bytes', async () => {
    const { importAsset, files, assets } = setup();
    const info = { sha256: HASH, format: 'png', width: 10, height: 10 } as const;
    files.addImage('D:\\a.png', info);
    files.addImage('D:\\copy of a.png', info);

    const [first, second] = await Promise.all([
      importAsset({ projectId: PROJECT.id, path: 'D:\\a.png' }),
      importAsset({ projectId: PROJECT.id, path: 'D:\\copy of a.png' }),
    ]);

    expect(second).toEqual(first);
    expect(assets.rows).toHaveLength(1);
  });

  it('refuses an unknown project, a missing file and a file that is not an image', async () => {
    const { importAsset, files } = setup();
    files.disk.set('D:\\notes.txt', { text: 'hello' });

    await expect(
      importAsset({ projectId: 'prj_bbbbbbbbbb', path: 'D:\\a.png' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      importAsset({ projectId: PROJECT.id, path: 'D:\\gone.png' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      importAsset({ projectId: PROJECT.id, path: 'D:\\notes.txt' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});

describe('makeResolveImages', () => {
  it('gives frames and assets their path, hash and size, in order', async () => {
    const { importAsset, files, assets, frames } = setup();
    files.addImage('D:\\a.png', { sha256: HASH, format: 'png', width: 10, height: 20 });
    const asset = await importAsset({ projectId: PROJECT.id, path: 'D:\\a.png' });
    frames.insert(frame(1));
    const resolve = makeResolveImages({ frames, assets });

    expect(resolve(PROJECT.id, [frame(1).id, asset.id])).toEqual([
      {
        ref: 'frm_0000000001',
        sha256: 'c'.repeat(64),
        path: 'E:\\out\\t\\t_m_s1.png',
        width: 512,
        height: 640,
      },
      { ref: asset.id, sha256: HASH, path: asset.path.win, width: 10, height: 20 },
    ]);
  });

  it('treats a missing ref and one of another project alike: NOT_FOUND', () => {
    const { assets, frames } = setup();
    frames.insert(frame(1, { projectId: 'prj_bbbbbbbbbb' }));
    const resolve = makeResolveImages({ frames, assets });

    expect(() => resolve(PROJECT.id, ['frm_0000000001'])).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND' }) as Error,
    );
    expect(() => resolve(PROJECT.id, ['ast_zzzzzzzzzz'])).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND' }) as Error,
    );
  });

  it('does not hand out a frame that was deleted for good (its file is gone)', () => {
    const { assets, frames } = setup();
    frames.insert(frame(1, { status: 'purged' }));
    const resolve = makeResolveImages({ frames, assets });

    expect(() => resolve(PROJECT.id, ['frm_0000000001'])).toThrow(
      expect.objectContaining({ code: 'NOT_FOUND' }) as Error,
    );
  });
});

describe('frame queries', () => {
  it('gets a frame by id or says NOT_FOUND', async () => {
    const { frames } = setup();
    frames.insert(frame(1));
    const get = makeGetFrame({ frames });

    expect(await get({ id: 'frm_0000000001' })).toEqual(frame(1));
    await expect(get({ id: 'frm_0000000002' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('lists newest first with filters and pages', async () => {
    const { frames } = setup();
    [1, 2, 3].forEach((n) => {
      frames.insert(frame(n, n === 2 ? { status: 'trashed' } : {}));
    });
    const list = makeListFrames({ frames });

    // The trashed frame 2 is hidden unless asked for.
    const page = await list({ projectId: PROJECT.id, limit: 1 });
    expect(page.items.map((item) => item.id)).toEqual(['frm_0000000003']);
    expect(page.nextCursor).not.toBeNull();
    const rest = await list({ projectId: PROJECT.id, limit: 1, cursor: page.nextCursor ?? '' });
    expect(rest.items.map((item) => item.id)).toEqual(['frm_0000000001']);
    expect(rest.nextCursor).toBeNull();
    expect((await list({ status: 'trashed' })).items.map((item) => item.id)).toEqual([
      'frm_0000000002',
    ]);
  });

  it('lists one frame per card by default, every version for a turn or when asked', async () => {
    const { frames } = setup();
    frames.insert(frame(1));
    frames.insert(frame(2, { cardId: 'frm_0000000001' }));
    frames.insert(frame(3));
    const list = makeListFrames({ frames });
    const ids = async (filter: Parameters<typeof list>[0]) =>
      (await list({ projectId: PROJECT.id, ...filter })).items.map((item) => item.id).toSorted();

    expect(await ids({})).toEqual(['frm_0000000002', 'frm_0000000003']);
    expect(await ids({ versions: 'all' })).toEqual([
      'frm_0000000001',
      'frm_0000000002',
      'frm_0000000003',
    ]);
    expect(await ids({ turnId: 'trn_aaaaaaaaaa' })).toHaveLength(3);
    expect(await ids({ turnId: 'trn_aaaaaaaaaa', versions: 'main' })).toHaveLength(2);
  });
});

describe('assertActiveFrame', () => {
  it('names the status of a frame it refuses, so the window tells a deleted one from one in the trash', () => {
    expect(() => {
      assertActiveFrame(frame(1, { status: 'purged' }));
    }).toThrow(
      expect.objectContaining({
        code: 'INVALID_INPUT',
        details: { frameId: 'frm_0000000001', status: 'purged' },
      }) as Error,
    );
    expect(() => {
      assertActiveFrame(frame(2, { status: 'trashed' }));
    }).toThrow(
      expect.objectContaining({
        details: { frameId: 'frm_0000000002', status: 'trashed' },
      }) as Error,
    );
    expect(() => {
      assertActiveFrame(frame(3));
    }).not.toThrow();
  });
});
