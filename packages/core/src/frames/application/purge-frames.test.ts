import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { GENERATED_PARTS } from '../../testing/frame-actions-world.ts';
import {
  FAKE_TRASH_PLACES,
  makeFixedClock,
  makeMemoryAssets,
  makeMemoryEventBus,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeMemoryProjects,
  makeMemoryWorkspaces,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeMemoryPickJournal } from '../testing/index.ts';
import { makeFrameActions } from './change-frames.ts';
import { makeGetFrame, makeListFrames } from './get-frame.ts';
import { makeGetPreview, makePreviewEncodes } from './get-preview.ts';

import type { FrameFiles, ImageResizer } from './ports.ts';
import type { Frame, FrameId, Project } from '@onart/contracts';

/** `frames.purge` over the fakes: what is deleted, what stays, what is refused (the real files are in `infra`). */
const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};
const OTHER: Project = {
  ...PROJECT,
  id: 'prj_bbbbbbbbbb',
  slug: 'other',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\other', wsl: '/mnt/e/other' },
};
const INFO = { sha256: 'c'.repeat(64), format: 'png', width: 512, height: 640 } as const;
const THUMBS = 'E:\\data\\cache\\thumbs';
const idOf = (n: number): FrameId => `frm_${String(n).padStart(10, '0')}`;

const frame = (n: number, over: Partial<Frame> = {}): Frame => {
  const root = over.projectId === OTHER.id ? 'E:\\other' : 'E:\\out';
  const wsl = root.replace('E:\\', '/mnt/e/');
  return {
    id: idOf(n),
    key: String(n % 10).repeat(64),
    imageSha256: 'c'.repeat(64),
    projectId: PROJECT.id,
    threadId: 'thr_aaaaaaaaaa',
    turnId: 'trn_aaaaaaaaaa',
    jobId: 'job_aaaaaaaaaa',
    ...GENERATED_PARTS,
    seed: n,
    width: 512,
    height: 640,
    files: {
      image: { win: `${root}\\t\\t_m_s${String(n)}.png`, wsl: `${wsl}/t/t_m_s${String(n)}.png` },
      sidecar: {
        win: `${root}\\t\\t_m_s${String(n)}.json`,
        wsl: `${wsl}/t/t_m_s${String(n)}.json`,
      },
    },
    status: 'active',
    ...over,
  } as Frame;
};

const setup = (frames: Frame[]) => {
  const clock = makeFixedClock('2026-10-17T09:00:00.000Z');
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  projects.insert(OTHER);
  const repo = makeMemoryFrames();
  const files = makeMemoryFrameFiles();
  const journal = makeMemoryPickJournal();
  const assets = makeMemoryAssets();
  const bus = makeMemoryEventBus(clock);
  for (const item of frames) {
    repo.insert(item);
    files.addImage(item.files.image.win, INFO);
    files.disk.set(item.files.sidecar.win, { text: `{"id":"${item.id}"}` });
  }
  return {
    repo,
    files,
    journal,
    assets,
    bus,
    projects,
    clock,
    ...makeFrameActions({
      frames: repo,
      files,
      journal,
      assets,
      projects,
      bus,
      clock,
      thumbsDir: THUMBS,
      workspaces: makeMemoryWorkspaces(),
      trash: FAKE_TRASH_PLACES,
      ids: makeSequentialIds(),
    }),
    list: makeListFrames({ frames: repo }),
  };
};

const thumbsOf = (n: number): string[] =>
  [256, 768, 1600].map((size) => `${THUMBS}\\${idOf(n)}_${String(size)}.webp`);

/** A setup where frames 1..`trashed` are in the trash and `active` more are not, each with its previews in the cache. */
const setupTrash = async (trashed: number, active = 0) => {
  const s = setup(Array.from({ length: trashed + active }, (_unused, index) => frame(index + 1)));
  for (let n = 1; n <= trashed + active; n += 1) {
    for (const path of thumbsOf(n)) {
      s.files.disk.set(path, {});
    }
  }
  if (trashed > 0) {
    await s.trashFrames({
      ids: Array.from({ length: trashed }, (_unused, index) => idOf(index + 1)),
    });
  }
  s.bus.events.length = 0;
  s.journal.entries.length = 0;
  return s;
};

describe('purgeFrames', () => {
  it('deletes the PNG, the sidecar and the previews of a trashed frame, keeps its row, touches nothing else', async () => {
    const s = await setupTrash(2, 1);
    const other = [...s.files.disk.keys()].filter(
      (path) => !path.includes('s1.') && !path.includes(idOf(1)),
    );

    const result = await s.purgeFrames({ ids: [idOf(1)] });

    expect(result).toEqual({ purged: 1, ids: [idOf(1)] });
    expect([...s.files.disk.keys()].sort()).toEqual(other.sort());
    expect(s.files.disk.has('E:\\gallery\\_trash\\t_m_s2.png')).toBe(true);
    expect(s.files.disk.has('E:\\out\\t\\t_m_s3.png')).toBe(true);
    expect(s.files.disk.has(thumbsOf(2)[0] ?? '')).toBe(true);
    expect(s.repo.findById(idOf(1))).toMatchObject({
      status: 'purged',
      projectId: PROJECT.id,
      files: { image: { win: 'E:\\gallery\\_trash\\t_m_s1.png' } },
    });
    expect(s.repo.findById(idOf(2))?.status).toBe('trashed');
    expect(s.repo.findActiveByKey(PROJECT.id, '1'.repeat(64))).toBeUndefined();
    expect((await s.list({ projectId: PROJECT.id, trashed: true })).items.map((f) => f.id)).toEqual(
      [idOf(2)],
    );
    expect((await s.list({ projectId: PROJECT.id })).items.map((f) => f.id)).toEqual([idOf(3)]);
  });

  it('keeps a trashed row’s name taken after the user emptied the shared trash: its purge never meets a newer frame', async () => {
    // a frame of another project with the same file name
    const twin = frame(2, {
      projectId: OTHER.id,
      files: {
        image: { win: 'E:\\other\\t\\t_m_s1.png', wsl: '/x' },
        sidecar: { win: 'E:\\other\\t\\t_m_s1.json', wsl: '/x' },
      },
    });
    const s = setup([frame(1), twin]);
    await s.trashFrames({ ids: [idOf(1)] });
    // the user empties `_trash` in Explorer while the studio runs
    s.files.disk.delete('E:\\gallery\\_trash\\t_m_s1.png');
    s.files.disk.delete('E:\\gallery\\_trash\\t_m_s1.json');

    await s.trashFrames({ ids: [idOf(2)] });
    await s.purgeFrames({ ids: [idOf(1)] });

    expect(s.repo.findById(idOf(2))?.files.image.win).toBe('E:\\gallery\\_trash\\t_m_s1_v2.png');
    expect(s.files.disk.has('E:\\gallery\\_trash\\t_m_s1_v2.png')).toBe(true);
    expect(s.files.disk.has('E:\\gallery\\_trash\\t_m_s1_v2.json')).toBe(true);
  });

  it('journals each purge as the user’s, announces it, then the purged frames in one frame.updated', async () => {
    const s = await setupTrash(3);
    await s.purgeFrames({ ids: [idOf(1), idOf(3), idOf(1)] });
    expect(s.journal.entries.map((entry) => [entry.frameId, entry.action, entry.author])).toEqual([
      [idOf(1), 'purge', 'user'],
      [idOf(3), 'purge', 'user'],
    ]);
    expect(s.bus.events.map((event) => event.type)).toEqual([
      'pick.changed',
      'pick.changed',
      'frame.updated',
    ]);
    expect(s.bus.events.at(-1)?.data).toEqual({ ids: [idOf(1), idOf(3)] });
  });

  it('refuses an active frame with a typed detail and deletes nothing, not even the trashed ones of the call', async () => {
    const s = await setupTrash(1, 1);
    const before = [...s.files.disk.keys()].sort();

    await expect(s.purgeFrames({ ids: [idOf(1), idOf(2)] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'not-trashed', ids: [idOf(2)] },
    });

    expect([...s.files.disk.keys()].sort()).toEqual(before);
    expect(s.repo.findById(idOf(1))?.status).toBe('trashed');
    expect(s.bus.events).toEqual([]);
  });

  it('answers NOT_FOUND for an unknown id before deleting anything', async () => {
    const s = await setupTrash(1);
    const before = [...s.files.disk.keys()].sort();
    await expect(s.purgeFrames({ ids: [idOf(1), idOf(9)] })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect([...s.files.disk.keys()].sort()).toEqual(before);
  });

  it('empties the whole trash of every project with all: true, and leaves the active frames', async () => {
    const s = setup([
      frame(1),
      frame(2, { projectId: OTHER.id }),
      frame(3),
      frame(4, { projectId: OTHER.id }),
    ]);
    await s.trashFrames({ ids: [idOf(1), idOf(2)] });
    s.bus.events.length = 0;

    expect(await s.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID })).toEqual({
      purged: 2,
      ids: [idOf(2), idOf(1)],
    });

    expect(s.repo.rows.map((row) => row.status)).toEqual(['purged', 'purged', 'active', 'active']);
    expect([...s.files.disk.keys()].sort()).toEqual([
      'E:\\other\\t\\t_m_s4.json',
      'E:\\other\\t\\t_m_s4.png',
      'E:\\out\\t\\t_m_s3.json',
      'E:\\out\\t\\t_m_s3.png',
    ]);
    // newest first, as the trash lists them
    expect(
      s.bus.events.filter((event) => event.type === 'frame.updated').map((event) => event.data),
    ).toEqual([{ ids: [idOf(2), idOf(1)] }]);
    expect(await s.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID })).toEqual({
      purged: 0,
      ids: [],
    });
  });

  it('reaches every trashed frame past one page', async () => {
    const count = 501;
    const s = await setupTrash(count);
    expect(await s.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID })).toMatchObject({
      purged: count,
    });
    expect(s.repo.rows.every((row) => row.status === 'purged')).toBe(true);
    expect(s.files.disk.size).toBe(0);
  });

  it('proves every path lies in the project trash before deleting any file', async () => {
    const s = await setupTrash(2);
    const [first, second] = s.repo.rows;
    if (first === undefined || second === undefined) {
      throw new Error('two frames expected');
    }
    // a corrupt row of the second frame points at an active file of the project
    s.repo.update({
      ...second,
      files: { ...second.files, image: { win: 'E:\\out\\keep.png', wsl: '/mnt/e/out/keep.png' } },
    });
    s.files.disk.set('E:\\out\\keep.png', { info: INFO });
    const before = [...s.files.disk.keys()].sort();

    await expect(s.purgeFrames({ ids: [idOf(1), idOf(2)] })).rejects.toMatchObject({
      code: 'INTERNAL',
    });

    expect([...s.files.disk.keys()].sort()).toEqual(before);
    expect(s.repo.findById(first.id)?.status).toBe('trashed');
  });

  it('keeps the frames purged before a failure, announces them, and finishes on a retry', async () => {
    const s = await setupTrash(2);
    const real = s.files.remove.bind(s.files);
    let broken = true;
    const flaky: FrameFiles = {
      ...s.files,
      remove: (path) =>
        broken && path.includes('s2.png') ? Promise.reject(new Error('locked')) : real(path),
    };
    const actions = makeFrameActions({
      frames: s.repo,
      files: flaky,
      journal: s.journal,
      assets: s.assets,
      projects: (() => {
        const projects = makeMemoryProjects();
        projects.insert(PROJECT);
        return projects;
      })(),
      bus: s.bus,
      clock: makeFixedClock('2026-10-17T09:00:00.000Z'),
      thumbsDir: THUMBS,
      workspaces: makeMemoryWorkspaces(),
      trash: FAKE_TRASH_PLACES,
      ids: makeSequentialIds(),
    });

    await expect(actions.purgeFrames({ ids: [idOf(1), idOf(2)] })).rejects.toThrow('locked');
    expect(s.repo.findById(idOf(1))?.status).toBe('purged');
    expect(s.repo.findById(idOf(2))?.status).toBe('trashed');
    expect(
      s.bus.events.filter((event) => event.type === 'frame.updated').map((event) => event.data),
    ).toEqual([{ ids: [idOf(1)] }]);
    expect(s.journal.entries.map((entry) => entry.frameId)).toEqual([idOf(1)]);

    broken = false;
    expect(await actions.purgeFrames({ ids: [idOf(1), idOf(2)] })).toEqual({
      purged: 1,
      ids: [idOf(2)],
    });
    expect(s.repo.findById(idOf(2))?.status).toBe('purged');
    expect(s.files.disk.size).toBe(0);
  });

  it('turns every other action on a purged frame away', async () => {
    const s = await setupTrash(1);
    await s.purgeFrames({ ids: [idOf(1)] });
    await expect(s.restoreFrames({ ids: [idOf(1)] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(s.trashFrames({ ids: [idOf(1)] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(s.voteFrames({ ids: [idOf(1)], vote: 'like' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(s.commentFrame({ id: idOf(1), comment: 'x' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('waits for a preview encode that is running, then leaves no WebP behind', async () => {
    const s = setup([frame(1)]);
    await s.trashFrames({ ids: [idOf(1)] });
    const encodes = makePreviewEncodes();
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
      encodes,
    });
    const actions = makeFrameActions({
      frames: s.repo,
      files: s.files,
      journal: s.journal,
      assets: s.assets,
      projects: s.projects,
      bus: s.bus,
      clock: s.clock,
      thumbsDir: THUMBS,
      previews: encodes,
      workspaces: makeMemoryWorkspaces(),
      trash: FAKE_TRASH_PLACES,
      ids: makeSequentialIds(),
    });
    const encoding = getPreview({ id: idOf(1), size: 256 });
    await Promise.resolve();
    expect(encodes.running.size).toBe(1);

    let done = false;
    const purging = actions.purgeFrames({ ids: [idOf(1)] }).then((result) => {
      done = true;
      return result;
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(done).toBe(false);
    expect(s.files.disk.has('E:\\gallery\\_trash\\t_m_s1.png')).toBe(true);

    release();
    await encoding;
    expect(await purging).toEqual({ purged: 1, ids: [idOf(1)] });
    expect(s.files.disk.size).toBe(0);
    expect(s.repo.findById(idOf(1))?.status).toBe('purged');
  });
});
