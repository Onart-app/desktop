import { isMainFrame, MAIN_WORKSPACE_ID } from '@onart/contracts';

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
} from './index.ts';
import { makeFrameActions, makeListFrames } from '../frames/index.ts';
import { makeMemoryPickJournal } from '../frames/testing/index.ts';

import type { Frame, FrameId, Project } from '@onart/contracts';

/** The fixture of the tests of the frame actions (vote, comment, trash, favourite): two projects, frames on the fakes. */

export const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};
/** A second project of the same workspace. */
export const OTHER: Project = {
  ...PROJECT,
  id: 'prj_bbbbbbbbbb',
  slug: 'other',
  outputRoot: { win: 'E:\\other', wsl: '/mnt/e/other' },
};
/** What the fake disk reads every fixture image as. */
export const INFO = { sha256: 'c'.repeat(64), format: 'png', width: 512, height: 640 } as const;
const THUMBS = 'E:\\data\\cache\\thumbs';
/** The id of the n-th fixture frame. */
export const idOf = (n: number): FrameId => `frm_000000000${String(n)}`;

/** What a fixture frame's sidecar holds beside its place: a generated frame's parameters (a move rewrites the sidecar). */
export const GENERATED_PARTS = {
  origin: 'generated',
  author: 'user',
  mode: 't2i',
  transparent: false,
  parentId: null,
  warnings: [],
  createdAt: '2026-10-17T10:00:05.000Z',
  model: 'fake-model',
  adapterVersion: '1.0.0',
  engineVersion: 'fake 1',
  profile: 'sketch',
  prompt: 'a lighthouse at dusk',
  promptResolved: 'a lighthouse at dusk',
  negative: '',
  steps: 5,
  cfg: 1,
  refs: [],
  loras: [],
  timings: { queueMs: 1, runMs: 2 },
} as const;

/** An active frame of `PROJECT` (of `OTHER` with `projectId`), its files under the project's root. */
export const frame = (n: number, over: Partial<Frame> = {}): Frame => {
  const root = over.projectId === OTHER.id ? 'E:\\other' : 'E:\\out';
  const wsl = root.replace('E:\\', '/mnt/e/');
  return {
    id: idOf(n),
    key: String(n).repeat(64),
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

/** The frame actions and the list over fakes holding `frames` (their images and sidecars on the fake disk). */
export const setup = (frames: Frame[]) => {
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
    repo.insert(item, { asMain: isMainFrame(item) });
    files.addImage(item.files.image.win, INFO);
    files.disk.set(item.files.sidecar.win, { text: `{"id":"${item.id}"}` });
  }
  return {
    repo,
    files,
    journal,
    bus,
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
