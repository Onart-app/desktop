import { describe, expect, it } from 'vitest';

import { makeMoveAssets } from '../../frames/index.ts';
import { makeMemoryTrashDisk } from '../../frames/testing/index.ts';
import { purgeAsset } from '../../testing/purge-project-world.ts';
import {
  BANNER,
  BLANK,
  POSTER,
  refPath,
  workspaceWorld as world,
  type WorkspaceWorld,
} from '../../testing/workspace-delete-world.ts';

import type { Project } from '@onart/contracts';

const moveRefs = (s: WorkspaceWorld, from: Project, to: Project): Promise<number> =>
  makeMoveAssets({ assets: s.assets, files: s.files, disk: makeMemoryTrashDisk(s.files) })(
    from,
    to,
  );

describe('moving a workspace’s references', () => {
  it('moves an asset’s row and file, leaves one the target holds, and finishes a move that stopped after the file', async () => {
    const mine = purgeAsset('a', BANNER, refPath(BANNER, 'd'), 'd');
    const held = purgeAsset('b', BANNER, refPath(BANNER, 'e'), 'e');
    const stopped = purgeAsset('c', BANNER, refPath(BANNER, 'f'), 'f');
    const theirs = purgeAsset('x', POSTER, refPath(POSTER, 'e'), 'e');
    const s = await world([mine, held, stopped, theirs]);
    // a first attempt moved the file of `stopped` and died before its row followed
    await s.files.moveIn(refPath(BANNER, 'f'), refPath(POSTER, 'f'));

    const moved = await moveRefs(s, BANNER, POSTER);

    expect(moved).toBe(2);
    expect(
      s.assets
        .listByProject(POSTER.id)
        .map((row) => row.id)
        .sort(),
    ).toEqual([mine.id, stopped.id, theirs.id]);
    expect(s.assets.findById(held.id)?.projectId).toBe(BANNER.id);
    expect(s.files.disk.has(refPath(POSTER, 'd'))).toBe(true);
    expect(s.files.disk.has(refPath(BANNER, 'd'))).toBe(false);
    expect(s.files.disk.has(refPath(BANNER, 'e'))).toBe(true);
    expect(s.files.disk.has(refPath(POSTER, 'f'))).toBe(true);
  });

  it('adopts a file already at the target name (a retry after a crash, a stray copy): the row follows it and the source goes', async () => {
    const mine = purgeAsset('a', BANNER, refPath(BANNER, 'd'), 'd');
    const shared = purgeAsset('b', BANNER, refPath(BANNER, 'e'), 'e');
    const s = await world([mine, shared]);
    const sibling = { ...shared, id: 'ast_zzzzzzzzzz' as const, projectId: BLANK.id };
    s.assets.insert(sibling);
    // a stray copy of `mine` lies in the target; `shared`'s file is also named by another project’s asset
    for (const digit of ['d', 'e']) {
      s.files.disk.set(refPath(POSTER, digit), { ...s.files.disk.get(refPath(BANNER, digit)) });
    }

    const moved = await moveRefs(s, BANNER, POSTER);

    expect(moved).toBe(2);
    expect(s.assets.findById(mine.id)).toMatchObject({
      projectId: POSTER.id,
      path: { win: refPath(POSTER, 'd') },
    });
    expect(s.files.disk.has(refPath(BANNER, 'd'))).toBe(false);
    expect(s.files.disk.has(refPath(POSTER, 'd'))).toBe(true);
    // another asset still names the source of `shared`: it stays
    expect(s.files.disk.has(refPath(BANNER, 'e'))).toBe(true);
  });

  it('keeps the row of an asset whose project root is out of reach', async () => {
    const mine = purgeAsset('a', BLANK, refPath(BLANK, 'd'), 'd');
    const s = await world([mine]);
    s.files.disk.delete(refPath(BLANK, 'd'));

    await expect(moveRefs(s, BLANK, POSTER)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    expect(s.assets.findById(mine.id)?.projectId).toBe(BLANK.id);
  });

  it('moves only the row between two projects of one root', async () => {
    const twin = {
      ...POSTER,
      id: 'prj_7777777777' as const,
      slug: 'twin',
      name: 'twin',
      outputRoot: BANNER.outputRoot,
    };
    const mine = purgeAsset('a', BANNER, refPath(BANNER, 'd'), 'd');
    const s = await world([mine], [twin]);

    await moveRefs(s, BANNER, twin);

    expect(s.assets.findById(mine.id)?.projectId).toBe(twin.id);
    expect(s.files.disk.has(refPath(BANNER, 'd'))).toBe(true);
  });

  it('refuses to adopt a file of other bytes at the target name: a kept row keeps its file', async () => {
    const mine = purgeAsset('a', BANNER, refPath(BANNER, 'd'), 'd');
    const s = await world([mine]);
    s.files.disk.set(refPath(POSTER, 'd'), { text: 'other bytes' });
    const before = [...s.files.disk.keys()].sort();

    await expect(moveRefs(s, BANNER, POSTER)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'refs-differ' },
    });

    expect(s.assets.findById(mine.id)).toMatchObject({
      projectId: BANNER.id,
      path: { win: refPath(BANNER, 'd') },
    });
    expect([...s.files.disk.keys()].sort()).toEqual(before);
    expect(s.files.disk.get(refPath(BANNER, 'd'))).toBeDefined();
  });

  it('moves no file a row names outside the project’s references', async () => {
    const stray = purgeAsset('a', BANNER, 'D:\\lead\\coat.png', 'd');
    const s = await world([stray]);

    await expect(moveRefs(s, BANNER, POSTER)).rejects.toMatchObject({ code: 'INTERNAL' });

    expect(s.files.disk.has('D:\\lead\\coat.png')).toBe(true);
    expect(s.assets.findById(stray.id)?.projectId).toBe(BANNER.id);
  });
});
