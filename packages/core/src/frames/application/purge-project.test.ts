import { describe, expect, it } from 'vitest';

import {
  closedFor as closed,
  PURGE_FERN as FERN,
  PURGE_OTHER as OTHER,
  PURGE_THUMBS as THUMBS,
  purgeAsset as asset,
  purgeFrame as frame,
  purgeIdOf as idOf,
  purgeProjectOf as project,
  setupPurge as setup,
  keepFolders,
} from '../../testing/purge-project-world.ts';
import { makeFixedClock } from '../../testing/index.ts';
import { makeDeleteProject } from '../../projects/index.ts';
import { makeGetFrame } from './get-frame.ts';
import { makeGetPreview } from './get-preview.ts';

import type { ImageResizer } from './ports.ts';
import type { Frame } from '@onart/contracts';

/** `purgeProject` (the files of `projects.delete`) over the fakes. */
const ALL = { all: true, workspaceId: FERN.workspaceId } as const;

describe('purgeProject', () => {
  it('deletes the files of active and imported frames and keeps the trashed ones', async () => {
    const imported = {
      ...frame(4, FERN),
      origin: 'imported',
      upload: { name: 'a.jpg', format: 'jpeg', bytes: 10 },
    } as unknown as Frame;
    const s = setup([
      frame(1, FERN),
      frame(2, FERN, 't'),
      frame(3, FERN),
      imported,
      frame(5, OTHER),
    ]);
    await s.trashFrames({ ids: [idOf(3)] });
    s.bus.events.length = 0;
    keepFolders(s.files, 'E:\\gallery\\fern\\t', FERN.outputRoot.win);

    const result = await closed(s, FERN.id).purgeProject(FERN);

    expect(result).toEqual({ frames: 3, assets: 0, kept: 1 });
    for (const n of [1, 2, 4]) {
      expect(s.repo.findById(idOf(n))?.status).toBe('purged');
    }
    expect(s.repo.findById(idOf(3))?.status).toBe('trashed');
    expect([...s.files.disk.keys()].filter((path) => !path.startsWith(THUMBS)).sort()).toEqual(
      [
        'E:\\gallery\\other\\n5.png',
        'E:\\gallery\\other\\n5.json',
        'E:\\gallery\\_trash\\n3.png',
        'E:\\gallery\\_trash\\n3.json',
      ].sort(),
    );
    expect(s.files.removedFolders).toContain('E:\\gallery\\fern\\t');
    expect(s.files.removedFolders.at(-1)).toBe('E:\\gallery\\fern');
  });

  it('announces the purged frames in one frame.updated', async () => {
    const s = setup([frame(1, FERN), frame(2, FERN)]);
    await closed(s, FERN.id).purgeProject(FERN);
    expect(s.bus.events.map((event) => [event.type, event.data])).toEqual([
      ['frame.updated', { ids: [idOf(2), idOf(1)] }],
    ]);
  });

  it('keeps a file no row names and the folder that holds it; removes the folders it emptied', async () => {
    const s = setup([frame(1, FERN, 't'), frame(2, FERN, 'kept'), frame(3, FERN)]);
    await s.trashFrames({ ids: [idOf(1)] });
    s.files.disk.set('E:\\gallery\\fern\\kept\\notes.txt', { text: 'mine' });
    keepFolders(s.files, 'E:\\gallery\\fern\\t');

    await closed(s, FERN.id).purgeProject(FERN);

    expect([...s.files.disk.keys()].filter((path) => path.startsWith(FERN.outputRoot.win))).toEqual(
      ['E:\\gallery\\fern\\kept\\notes.txt'],
    );
    expect(s.files.removedFolders).toContain('E:\\gallery\\fern\\t');
    expect(s.files.removedFolders).not.toContain('E:\\gallery\\fern\\kept');
    expect(s.files.removedFolders).not.toContain('E:\\gallery\\fern');
  });

  it('removes folders deepest first and the root last, when the root is named as the slug and empty', async () => {
    const s = setup([frame(1, FERN, 'a\\b')]);
    keepFolders(s.files, 'E:\\gallery\\fern\\a\\b', 'E:\\gallery\\fern\\a', FERN.outputRoot.win);

    await closed(s, FERN.id).purgeProject(FERN);

    expect(s.files.removedFolders.at(-1)).toBe('E:\\gallery\\fern');
    const depth = (path: string): number => path.split('\\').length;
    const folders = s.files.removedFolders.slice(0, -1).map(depth);
    expect(folders).toEqual([...folders].sort((a, b) => b - a));
    expect(s.files.removedFolders).toContain('E:\\gallery\\fern\\a\\b');
    expect(s.files.removedFolders).toContain('E:\\gallery\\fern\\a');
  });

  it('also tries the folders of frames purged earlier: an emptied trash leaves no tree behind', async () => {
    const s = setup([frame(1, FERN, 't')]);
    await s.trashFrames({ ids: [idOf(1)] });
    await s.purgeFrames({ ids: [idOf(1)] });
    expect(s.repo.findById(idOf(1))?.status).toBe('purged');
    expect(s.files.removedFolders).toEqual([]);
    keepFolders(s.files, 'E:\\gallery\\fern\\t', FERN.outputRoot.win);

    const result = await closed(s, FERN.id).purgeProject(FERN);

    expect(result).toEqual({ frames: 0, assets: 0, kept: 0 });
    expect(s.files.removedFolders).toContain('E:\\gallery\\fern\\t');
    expect(s.files.removedFolders.at(-1)).toBe('E:\\gallery\\fern');
  });

  it('keeps a root that is not named as the slug, empty or not', async () => {
    const own = project('fern', FERN.id, 'E:\\my pictures');
    const s = setup([frame(1, own, 'a')], { owners: [own, OTHER] });
    keepFolders(s.files, 'E:\\my pictures\\a');

    await closed(s, own.id).purgeProject(own);

    expect(s.files.removedFolders).toContain('E:\\my pictures\\a');
    expect(s.files.removedFolders).not.toContain('E:\\my pictures');
  });

  it('keeps a folder that is, or holds, another project root', async () => {
    const nested = project('nested', 'prj_cccccccccc', 'E:\\gallery\\fern\\nested');
    const s = setup([frame(1, FERN, 'nested\\deeper'), frame(2, nested)], {
      owners: [FERN, nested],
    });
    keepFolders(s.files, 'E:\\gallery\\fern\\nested\\deeper');

    await closed(s, FERN.id).purgeProject(FERN);

    expect(s.repo.findById(idOf(1))?.status).toBe('purged');
    expect(s.repo.findById(idOf(2))?.status).toBe('active');
    expect(s.files.removedFolders).toContain('E:\\gallery\\fern\\nested\\deeper');
    expect(s.files.removedFolders).not.toContain('E:\\gallery\\fern\\nested');
    expect(s.files.removedFolders).not.toContain('E:\\gallery\\fern');
    expect(s.files.disk.has('E:\\gallery\\fern\\nested\\n2.png')).toBe(true);
  });

  it('removes the asset files and counts them; an asset path another project also names stays', async () => {
    const solo = asset('a', FERN, `E:\\gallery\\fern\\.onart\\refs\\${'a'.repeat(64)}.png`, 'a');
    const shared = asset('b', FERN, `E:\\gallery\\fern\\.onart\\refs\\${'b'.repeat(64)}.png`, 'b');
    const twin = asset('c', OTHER, `E:\\GALLERY\\fern\\.onart\\refs\\${'b'.repeat(64)}.PNG`, 'b');
    const s = setup([], { assets: [solo, shared, twin] });
    keepFolders(s.files, 'E:\\gallery\\fern\\.onart\\refs');

    const result = await closed(s, FERN.id).purgeProject(FERN);

    expect(result).toEqual({ frames: 0, assets: 1, kept: 0 });
    expect(s.files.disk.has(solo.path.win)).toBe(false);
    expect(s.files.disk.has(shared.path.win)).toBe(true);
    // the shared file stays, so its folder is not empty and stays too
    expect(s.files.removedFolders).not.toContain('E:\\gallery\\fern\\.onart\\refs');
  });

  it('refuses a path outside the root as INTERNAL before any file goes', async () => {
    const stray = frame(2, FERN, '', {
      files: {
        image: { win: 'E:\\elsewhere\\x.png', wsl: '/x' },
        sidecar: { win: 'E:\\elsewhere\\x.json', wsl: '/x' },
      },
    });
    const s = setup([frame(1, FERN), stray]);
    const before = [...s.files.disk.keys()].sort();

    await expect(closed(s, FERN.id).purgeProject(FERN)).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect([...s.files.disk.keys()].sort()).toEqual(before);
    expect(s.repo.findById(idOf(1))?.status).toBe('active');
    expect(s.bus.events).toEqual([]);
  });

  it('refuses an asset path outside <root>\\.onart\\refs as INTERNAL before any file goes', async () => {
    const bad = asset('a', FERN, 'E:\\gallery\\fern\\other-place.png');
    const s = setup([frame(1, FERN)], { assets: [bad] });
    await expect(closed(s, FERN.id).purgeProject(FERN)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
    expect(s.files.disk.has('E:\\gallery\\fern\\n1.png')).toBe(true);
  });

  it('waits for a preview encode that is running, then leaves no WebP behind', async () => {
    const s = setup([frame(1, FERN)], { thumbs: false });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const resizer: ImageResizer = {
      toWebp: async ({ target }) => {
        await gate;
        s.files.disk.set(target, { text: 'webp' });
      },
    };
    const getPreview = makeGetPreview({
      getFrame: makeGetFrame({ frames: s.repo }),
      files: s.files,
      resizer,
      thumbsDir: THUMBS,
      encodes: s.previews,
    });
    const encoding = getPreview({ id: idOf(1), size: 256 });
    await Promise.resolve();
    expect(s.previews.running.size).toBe(1);

    let done = false;
    const purging = closed(s, FERN.id)
      .purgeProject(FERN)
      .then((result) => {
        done = true;
        return result;
      });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(done).toBe(false);
    expect(s.files.disk.has('E:\\gallery\\fern\\n1.png')).toBe(true);

    release();
    await encoding;
    expect(await purging).toEqual({ frames: 1, assets: 0, kept: 0 });
    expect(s.files.disk.size).toBe(0);
  });

  it('holds the frame actions lock: a trash queued behind it runs after', async () => {
    const s = setup([frame(1, FERN), frame(2, OTHER)]);
    const order: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const real = s.files.remove.bind(s.files);
    s.files.remove = async (path) => {
      await gate;
      return real(path);
    };

    const purging = closed(s, FERN.id)
      .purgeProject(FERN)
      .then(() => order.push('purge'));
    const trashing = s.trashFrames({ ids: [idOf(2)] }).then(() => order.push('trash'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual([]);

    release();
    await Promise.all([purging, trashing]);
    expect(order).toEqual(['purge', 'trash']);
  });
});

describe('the frame actions beside a closed project', () => {
  it('skips the frames of a closed project in a purge of the whole trash', async () => {
    const s = setup([frame(1, FERN), frame(2, OTHER)]);
    await s.trashFrames({ ids: [idOf(1), idOf(2)] });
    s.projects.close(FERN.id);

    const result = await s.purgeFrames(ALL);

    expect(result).toEqual({ purged: 1, ids: [idOf(2)] });
    expect(s.repo.findById(idOf(1))?.status).toBe('trashed');
    expect(s.repo.findById(idOf(2))?.status).toBe('purged');
  });

  it('answers NOT_FOUND to trash and restore of a frame whose project is closed', async () => {
    const s = setup([frame(1, FERN), frame(2, FERN)]);
    await s.trashFrames({ ids: [idOf(2)] });
    s.projects.close(FERN.id);

    await expect(s.trashFrames({ ids: [idOf(1)] })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(s.restoreFrames({ ids: [idOf(2)] })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(s.purgeFrames({ ids: [idOf(2)] })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('runs a whole-trash purge queued behind purgeProject without failing', async () => {
    const s = setup([frame(1, FERN), frame(2, OTHER)]);
    await s.trashFrames({ ids: [idOf(2)] });
    s.projects.close(FERN.id);

    const [, purged] = await Promise.all([s.purgeProject(FERN), s.purgeFrames(ALL)]);

    expect(purged).toEqual({ purged: 1, ids: [idOf(2)] });
    expect(s.repo.findById(idOf(1))?.status).toBe('purged');
    expect(s.repo.findById(idOf(2))?.status).toBe('purged');
  });
});

/**
 * The user's «Тест» as his database holds it: the studio folder was renamed `E:\MyStudio` → `E:\Studio`, the
 * data-dir repair moved the root and the rows whose files it found, and left the one frame whose files were gone
 * under the old prefix — outside its root. Five trashed frames lie in the shared trash, six purged rows keep old paths.
 */
describe('the user’s «Тест»: a frame outside its root whose files are gone', () => {
  const GALLERY = 'E:\\Studio\\data\\projects';
  const OLD = 'E:\\MyStudio\\data\\projects\\test';
  const TEST = project('test', 'prj_txrfzzmzaa', `${GALLERY}\\test`);
  const BROKEN = 'frm_q37wxe91xh';
  const BROKEN_NAME = 'main_qwen21_standard_s1986649467';
  const pair = (folder: string, name: string) => ({
    image: { win: `${folder}\\${name}.png`, wsl: '/x' },
    sidecar: { win: `${folder}\\${name}.json`, wsl: '/x' },
  });
  const TRASHED = {
    frm_jtbeatkkx0: 'paste-20261022-212940',
    frm_2baffz7ce6: 'main_qwen21_standard_s1756566370',
    frm_7614wbt8wt: 'main_qwen21_standard_s1170906334',
    frm_hb0w8m39dn: 'main_qwen21_standard_s1411666919',
    frm_1hz5mtdsz2: 'main_qwen21_detail_s1411666919',
  };
  const PURGED = {
    frm_x9xhad3czw: 'main_qwen21_standard_s1909357566',
    frm_d5qbt734x2: 'main_qwen21_standard_s1298497551',
    frm_0knwj9pxfx: 'main_qwen21_standard_s1411666919_2048',
    frm_q5wgjb3xev: 'main_qwen21_standard_s952278687',
    frm_af69knxw0d: 'main_qwen21_standard_s1239549879',
    frm_aeqr6t0ewm: 'main_qwen21_standard_s1168190163',
  };

  /** His rows over the fakes: on disk only the trashed frames' files and the broken frame's one preview. */
  const lead = () => {
    const row = (n: number, id: string, over: Partial<Frame>) =>
      frame(n, TEST, '', { id: id as Frame['id'], ...over });
    const s = setup(
      [
        row(1, BROKEN, { files: pair(OLD, BROKEN_NAME) }),
        ...Object.entries(TRASHED).map(([id, name], i) =>
          row(10 + i, id, {
            status: 'trashed',
            trashedFrom: { path: `${name}.png` },
            files: pair(`${GALLERY}\\_trash`, name),
          }),
        ),
        ...Object.entries(PURGED).map(([id, name], i) =>
          row(20 + i, id, { status: 'purged', files: pair(`${OLD}\\_trash`, name) }),
        ),
      ],
      { owners: [TEST], gallery: GALLERY, thumbs: false },
    );
    for (const path of [...s.files.disk.keys()].filter((key) => key.startsWith('E:\\MyStudio'))) {
      s.files.disk.delete(path);
    }
    s.files.disk.set(`${THUMBS}\\${BROKEN}_256.webp`, {});
    const before = [...s.files.disk.keys()].filter((key) => !key.includes(BROKEN)).sort();
    return { s, before, disk: () => [...s.files.disk.keys()].sort() };
  };

  it('trashes the frame in its row alone, then purges it; no other file goes', async () => {
    const { s, before, disk } = lead();

    await s.trashFrames({ ids: [BROKEN] });

    expect(s.repo.findById(BROKEN)).toMatchObject({
      status: 'trashed',
      trashedFrom: { path: `${BROKEN_NAME}.png` },
      files: { image: { win: `${GALLERY}\\_trash\\${BROKEN_NAME}.png` } },
    });

    await expect(s.purgeFrames({ ids: [BROKEN] })).resolves.toEqual({ purged: 1, ids: [BROKEN] });

    expect(s.repo.findById(BROKEN)?.status).toBe('purged');
    expect(disk()).toEqual(before);
  });

  it('deletes the project: the frame purged in its row alone, the trashed ones kept for the tombstone', async () => {
    const { s, before, disk } = lead();
    const deleteProject = makeDeleteProject({
      projects: s.projects,
      bus: s.bus,
      clock: makeFixedClock('2026-10-30T08:30:00.000Z'),
      busy: () => false,
      holds: () => false,
      quiet: (_id, work) => Promise.resolve(work()),
      removeFiles: s.purgeProject,
    });

    await expect(deleteProject({ id: TEST.id })).resolves.toEqual({
      id: TEST.id,
      frames: 1,
      assets: 0,
    });

    expect(s.repo.findById(BROKEN)?.status).toBe('purged');
    expect(s.projects.findTombstone(TEST.id)).toBeDefined();
    expect(disk()).toEqual(before);
  });
});
