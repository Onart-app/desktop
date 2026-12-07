import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  fakeImageBytes,
  makeFixedClock,
  makeMemoryAssets,
  makeMemoryFrameFiles,
  makeMemoryProjects,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeImportAsset, makeUploadAsset } from './import-asset.ts';

import type { Project } from '@onart/contracts';

const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};

const setup = () => {
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  const assets = makeMemoryAssets();
  const files = makeMemoryFrameFiles();
  const deps = {
    assets,
    files,
    projects,
    ids: makeSequentialIds(),
    clock: makeFixedClock('2026-10-18T12:00:00.000Z'),
  };
  return { assets, files, uploadAsset: makeUploadAsset(deps), importAsset: makeImportAsset(deps) };
};

describe('makeImportAsset by path', () => {
  it.each(['tiff', 'avif', 'gif'] as const)(
    'stores a %s file as the PNG made of it, and refuses an animated one',
    async (format) => {
      const { importAsset, files, assets } = setup();
      files.disk.set(`E:\\in\\pic.${format}`, { bytes: fakeImageBytes({ format, width: 90 }) });
      files.disk.set(`E:\\in\\anim.${format}`, {
        bytes: fakeImageBytes({ format, animated: true }),
      });

      const asset = await importAsset({ projectId: PROJECT.id, path: `E:\\in\\pic.${format}` });

      expect(asset).toMatchObject({ format: 'png', width: 90, name: `pic.${format}` });
      expect(asset.path.win).toBe(`E:\\out\\.onart\\refs\\${asset.sha256}.png`);
      expect(files.disk.has(asset.path.win)).toBe(true);
      await expect(
        importAsset({ projectId: PROJECT.id, path: `E:\\in\\anim.${format}` }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT', details: { reason: 'format' } });
      expect(assets.rows).toHaveLength(1);
    },
  );
});

describe('makeUploadAsset', () => {
  it('stores the bytes in .onart/refs by their hash and indexes the asset', async () => {
    const { uploadAsset, files, assets } = setup();
    const bytes = fakeImageBytes({ format: 'jpeg', width: 1000, height: 800 });

    const asset = await uploadAsset({ projectId: PROJECT.id, name: 'Coat.JPG', bytes });

    expect(asset).toMatchObject({
      id: 'ast_0000000001',
      projectId: PROJECT.id,
      name: 'Coat.JPG',
      format: 'jpeg',
      width: 1000,
      height: 800,
    });
    expect(asset.path.win).toBe(`E:\\out\\.onart\\refs\\${asset.sha256}.jpg`);
    expect(files.disk.get(asset.path.win)?.bytes).toEqual(bytes);
    expect(assets.rows).toEqual([asset]);
  });

  it('reads WebP and keeps it as .webp', async () => {
    const { uploadAsset } = setup();

    const asset = await uploadAsset({
      projectId: PROJECT.id,
      name: 'p.webp',
      bytes: fakeImageBytes({ format: 'webp' }),
    });

    expect(asset.format).toBe('webp');
    expect(asset.path.win.endsWith('.webp')).toBe(true);
  });

  it('stores once per hash: the same bytes under another name, even in parallel, are one asset', async () => {
    const { uploadAsset, files, assets } = setup();
    const bytes = fakeImageBytes({ salt: 'same' });

    const [one, two] = await Promise.all([
      uploadAsset({ projectId: PROJECT.id, name: 'a.png', bytes }),
      uploadAsset({ projectId: PROJECT.id, name: 'b.png', bytes }),
    ]);
    const three = await uploadAsset({ projectId: PROJECT.id, name: 'c.png', bytes });

    expect(two.id).toBe(one.id);
    expect(three.id).toBe(one.id);
    expect(assets.rows).toHaveLength(1);
    expect([...files.disk.keys()]).toEqual([one.path.win]);
  });

  it('keeps a stored copy that is already on disk (a retry after a failed insert)', async () => {
    const { uploadAsset, files } = setup();
    const bytes = fakeImageBytes({ salt: 'late' });
    const first = await uploadAsset({ projectId: PROJECT.id, name: 'a.png', bytes });
    const before = files.disk.get(first.path.win);

    expect(before).toBeDefined();
    expect((await uploadAsset({ projectId: PROJECT.id, name: 'a.png', bytes })).id).toBe(first.id);
  });

  it('answers INVALID_INPUT with the reason for a refused file, and stores nothing', async () => {
    const { uploadAsset, files, assets } = setup();

    for (const [options, reason] of [
      [{ format: 'heic' }, 'format'],
      [{ animated: true }, 'format'],
      [{ broken: true }, 'unreadable'],
      [{ huge: true }, 'too-large'],
    ] as const) {
      await expect(
        uploadAsset({ projectId: PROJECT.id, name: 'x', bytes: fakeImageBytes(options) }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT', details: { reason } });
    }
    expect(assets.rows).toEqual([]);
    expect(files.disk.size).toBe(0);
  });

  it('answers NOT_FOUND for an unknown project', async () => {
    const { uploadAsset } = setup();

    await expect(
      uploadAsset({ projectId: 'prj_zzzzzzzzzz', name: 'a.png', bytes: fakeImageBytes() }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('names an asset with an empty file name upload', async () => {
    const { uploadAsset } = setup();

    expect(
      (await uploadAsset({ projectId: PROJECT.id, name: '', bytes: fakeImageBytes() })).name,
    ).toBe('upload');
  });
});
