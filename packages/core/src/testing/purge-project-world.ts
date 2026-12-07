import { isMainFrame, MAIN_WORKSPACE_ID, MAX_FRAMES_PER_CALL } from '@onart/contracts';

import { GENERATED_PARTS } from './frame-actions-world.ts';
import {
  FAKE_TRASH_PLACES,
  makeFixedClock,
  makeMemoryAssets,
  makeMemoryEventBus,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeMemoryKeepJournal,
  makeMemoryProjects,
  makeMemoryThreads,
  makeMemoryTurns,
  makeMemoryWorkspaces,
  makeSequentialIds,
} from './index.ts';
import {
  makeFrameActions,
  makeUploadAsset,
  makeEndEmptyTombstones,
  makeImportLock,
  makeListFrames,
  makePreviewEncodes,
} from '../frames/index.ts';
import { makeMemoryPickJournal } from '../frames/testing/index.ts';
import { makeEnsureThread } from '../threads/index.ts';

import type { Asset, Frame, FrameId, Project, ProjectId, Workspace } from '@onart/contracts';

/** What every fixture image reads as. */
const PURGE_INFO = { sha256: 'c'.repeat(64), format: 'png', width: 512, height: 640 } as const;

/** The fixtures of `purgeProject` (the files of `projects.delete`) over the fakes: a project at `E:\gallery\<slug>`. */
export const purgeProjectOf = (
  slug: string,
  id: ProjectId,
  root = `E:\\gallery\\${slug}`,
): Project => ({
  id,
  slug,
  name: slug,
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: root, wsl: root.replace('E:\\', '/mnt/e/').replaceAll('\\', '/') },
  createdAt: '2026-10-16T11:00:00.000Z',
});
/** The project the tests delete. */
export const PURGE_FERN = purgeProjectOf('fern', 'prj_aaaaaaaaaa');
/** A project beside it. */
export const PURGE_OTHER = purgeProjectOf('other', 'prj_bbbbbbbbbb');
/** The preview cache of the fixtures. */
export const PURGE_THUMBS = 'E:\\data\\cache\\thumbs';
/** The id of the n-th fixture frame. */
export const purgeIdOf = (n: number): FrameId => `frm_${String(n).padStart(10, '0')}`;

/** A frame of `owner` whose files lie at `<folder>\<name>` (the root when `folder` is empty). */
export const purgeFrame = (
  n: number,
  owner: Project,
  folder = '',
  over: Partial<Frame> = {},
): Frame => {
  const dir = folder === '' ? owner.outputRoot.win : `${owner.outputRoot.win}\\${folder}`;
  return {
    ...GENERATED_PARTS,
    seed: n,
    id: purgeIdOf(n),
    key: String(n % 10).repeat(64),
    imageSha256: 'c'.repeat(64),
    projectId: owner.id,
    threadId: 'thr_aaaaaaaaaa',
    turnId: 'trn_aaaaaaaaaa',
    jobId: 'job_aaaaaaaaaa',
    width: 512,
    height: 640,
    files: {
      image: { win: `${dir}\\n${String(n)}.png`, wsl: '/x' },
      sidecar: { win: `${dir}\\n${String(n)}.json`, wsl: '/x' },
    },
    status: 'active',
    ...over,
  } as Frame;
};

/** An asset of `owner` stored at `path`. */
export const purgeAsset = (id: string, owner: Project, path: string, digit = 'd'): Asset => ({
  id: `ast_${id.repeat(10)}`,
  projectId: owner.id,
  sha256: digit.repeat(64),
  name: 'ref.png',
  format: 'png',
  width: 10,
  height: 10,
  path: { win: path, wsl: '/x' },
  createdAt: '2026-10-16T11:00:00.000Z',
});

/** The three cached previews of the n-th fixture frame. */
const purgeThumbsOf = (n: number): string[] =>
  [256, 768, 1600].map((size) => `${PURGE_THUMBS}\\${purgeIdOf(n)}_${String(size)}.webp`);

interface SetupOptions {
  assets?: Asset[];
  owners?: Project[];
  thumbs?: boolean;
  /** The gallery folder in force, whose `_trash` is the shared trash (`E:\gallery` unless given). */
  gallery?: string;
  /** Workspaces beside «Основний» (a workspace delete's tests). */
  workspaces?: Workspace[];
  /** Wires the move of frames between projects over fake turns and threads; `inUse` is the lever of its in-use check. */
  relocation?: boolean;
}

/** Puts a frame in the index and its image, sidecar and (unless `thumbs` is false) three previews on the fake disk. */
const seedFrame = (
  repo: ReturnType<typeof makeMemoryFrames>,
  files: ReturnType<typeof makeMemoryFrameFiles>,
  item: Frame,
  thumbs: boolean,
): void => {
  repo.insert(item, { asMain: isMainFrame(item) });
  files.addImage(item.files.image.win, PURGE_INFO);
  files.disk.set(item.files.sidecar.win, { text: `{"id":"${item.id}"}` });
  if (thumbs) {
    for (const path of purgeThumbsOf(Number(item.id.slice(4)))) {
      files.disk.set(path, {});
    }
  }
};

/** The projects of a test: the given owners, else `fern` and `other`; a tombstone counts the trashed frames `repo` holds for it. */
const projectsOf = (
  repo: ReturnType<typeof makeMemoryFrames>,
  owners: Project[] = [PURGE_FERN, PURGE_OTHER],
) => {
  const projects = makeMemoryProjects({
    trashed: (id) =>
      repo.list({ projectId: id, status: 'trashed', limit: MAX_FRAMES_PER_CALL }).items.length,
  });
  for (const owner of owners) {
    projects.insert(owner);
  }
  return projects;
};

/** The assets of a test, each with its file on the fake disk. */
const assetsOf = (files: ReturnType<typeof makeMemoryFrameFiles>, list: Asset[] = []) => {
  const assets = makeMemoryAssets();
  for (const one of list) {
    assets.insert(one);
    files.addImage(one.path.win, PURGE_INFO);
  }
  return assets;
};

/** The frame actions over fakes holding `frames`, their files and previews on the fake disk. */
export const setupPurge = (frames: Frame[], options: SetupOptions = {}) => {
  const clock = makeFixedClock('2026-10-18T09:00:00.000Z');
  const repo = makeMemoryFrames();
  const projects = projectsOf(repo, options.owners);
  const files = makeMemoryFrameFiles();
  const assets = assetsOf(files, options.assets);
  const bus = makeMemoryEventBus(clock);
  const previews = makePreviewEncodes();
  const workspaces = makeMemoryWorkspaces(options.workspaces);
  const ids = makeSequentialIds();
  const inUse = new Set<FrameId>();
  const gallery = options.gallery;
  const trash =
    gallery === undefined ? FAKE_TRASH_PLACES : { ...FAKE_TRASH_PLACES, gallery: () => gallery };
  const endEmptyTombstones = makeEndEmptyTombstones({
    frames: repo,
    assets,
    files,
    projects,
    clock,
  });
  for (const item of frames) {
    seedFrame(repo, files, item, options.thumbs !== false);
  }
  const threads = makeMemoryThreads();
  const turns = makeMemoryTurns();
  const actions = makeFrameActions({
    frames: repo,
    files,
    journal: makeMemoryPickJournal(),
    assets,
    projects,
    bus,
    clock,
    thumbsDir: PURGE_THUMBS,
    previews,
    workspaces,
    trash,
    ids,
    ...(options.relocation === true && {
      relocation: {
        turns,
        ensureThread: makeEnsureThread({ threads, projects, ids, clock, bus }),
        importLock: makeImportLock(),
        keeps: makeMemoryKeepJournal(),
        framesInUse: (asked) => asked.filter((id) => inUse.has(id)),
        uploadAsset: makeUploadAsset({ assets, files, projects, ids, clock }),
        short: (model) => model,
      },
    }),
  });
  return {
    repo,
    files,
    assets,
    bus,
    clock,
    ids,
    projects,
    workspaces,
    previews,
    /** The frames a job reads (a move or a trash of one is refused): needs `relocation`. */
    inUse,
    /** The turns and threads the moved frames' twins are made in: needs `relocation`. */
    turns,
    threads,
    /** The start's end of the empty tombstones over the same fakes. */
    endEmptyTombstones,
    ...actions,
    list: makeListFrames({ frames: repo }),
  };
};

/** The project is closed as `projects.delete` does before it purges. */
export const closedFor = <T extends { projects: ReturnType<typeof makeMemoryProjects> }>(
  s: T,
  id: ProjectId,
) => {
  s.projects.close(id);
  return s;
};

/** Makes the folders a disk keeps once the files in them are gone: the fake port removes only a folder that is there. */
export const keepFolders = (
  files: Pick<ReturnType<typeof makeMemoryFrameFiles>, 'makeFolder'>,
  ...paths: string[]
): void => {
  for (const path of paths) {
    files.makeFolder(path);
  }
};
