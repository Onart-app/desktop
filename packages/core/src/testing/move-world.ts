import { isMainFrame, MAIN_WORKSPACE_ID } from '@onart/contracts';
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
import { makeFrameActions, makeImportLock, makeUploadAsset } from '../frames/index.ts';
import { makeMemoryPickJournal, makeMemoryTranscoder } from '../frames/testing/index.ts';
import { makeEnsureThread } from '../threads/index.ts';
import { GENERATED_PARTS, idOf, INFO } from './frame-actions-world.ts';

import type { FrameBytes, FrameFiles, FrameRepository, SessionPictures } from '../frames/index.ts';
import type {
  Frame,
  FrameId,
  GenerationRequest,
  Project,
  Thread,
  Turn,
  Workspace,
} from '@onart/contracts';

/** The fixture of the tests of moving frames between projects: three projects, three source turns, fakes. */

const project = (letter: string, slug: string): Project => ({
  id: `prj_${letter.repeat(10)}`,
  slug,
  name: slug,
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: `E:\\${slug}`, wsl: `/mnt/e/${slug}` },
  createdAt: '2026-10-16T11:00:00.000Z',
});
export const A = project('a', 'alpha');
export const B = project('b', 'bravo');
const C = project('c', 'charlie');
/** The anonymous session's workspace of the fixture. */
export const SESSION_WORKSPACE: Workspace = {
  id: 'wsp_ssssssssss',
  name: 'Анонімний сеанс',
  kind: 'anonymous',
  position: 1,
  createdAt: '2026-10-16T11:00:00.000Z',
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
};
/** «Сеанс», the project of the anonymous session: nothing may enter it from another project. */
export const SESSION: Project = {
  ...project('s', 'anonymous-session'),
  name: 'Сеанс',
  workspaceId: SESSION_WORKSPACE.id,
};
export const MAIN_A: Thread = {
  id: 'thr_aaaaaaaaaa',
  projectId: A.id,
  slug: 'main',
  createdAt: A.createdAt,
};
const SIDE_A: Thread = {
  id: 'thr_aaaaaaaaab',
  projectId: A.id,
  slug: 'lighthouse',
  createdAt: A.createdAt,
};

/** The request of the fixture's generation turns (their thread is replaced per turn). */
export const REQUEST: GenerationRequest = {
  projectId: A.id,
  threadId: MAIN_A.id,
  model: 'fake-model',
  mode: 't2i',
  prompt: 'a lighthouse at dusk',
  seeds: [1, 2],
  refs: ['frm_0000000099'],
};

/** A generation turn in the source project; `jobIds` as a real one has. */
const generateTurn = (id: Turn['id'], thread: Thread, at: string): Turn => ({
  kind: 'generate',
  id,
  projectId: A.id,
  threadId: thread.id,
  author: 'user',
  createdAt: at,
  request: { ...REQUEST, threadId: thread.id },
  jobIds: ['job_aaaaaaaaaa', 'job_aaaaaaaaab'],
});
export const T1 = generateTurn('trn_aaaaaaaaaa', MAIN_A, '2026-10-17T10:00:00.000Z');
export const T2 = generateTurn('trn_aaaaaaaaab', SIDE_A, '2026-10-17T11:00:00.000Z');
export const T3: Turn = {
  kind: 'import',
  id: 'trn_aaaaaaaaac',
  projectId: A.id,
  threadId: MAIN_A.id,
  author: 'user',
  createdAt: '2026-10-17T12:00:00.000Z',
};

/** An active frame of project A at `<root>\<name>.png` (or inside an old thread folder with `folder`). */
export const frameOf = (n: number, turn: Turn, over: Partial<Frame> = {}, folder = ''): Frame => {
  const dir = `E:\\alpha${folder === '' ? '' : `\\${folder}`}`;
  const wsl = dir.replace('E:\\', '/mnt/e/').replaceAll('\\', '/');
  return {
    id: idOf(n),
    key: String(n).repeat(64),
    imageSha256: INFO.sha256,
    projectId: A.id,
    threadId: turn.threadId,
    turnId: turn.id,
    jobId: 'job_aaaaaaaaaa',
    ...GENERATED_PARTS,
    width: 512,
    height: 640,
    seed: n,
    files: {
      image: { win: `${dir}\\pic${String(n)}.png`, wsl: `${wsl}/pic${String(n)}.png` },
      sidecar: { win: `${dir}\\pic${String(n)}.json`, wsl: `${wsl}/pic${String(n)}.json` },
    },
    status: 'active',
    ...over,
  } as Frame;
};

/** What `setupMove` can script. */
interface Options {
  /** The frames in use by a job. */
  inUse?: FrameId[];
  /**
   * The anonymous session's sealed files over the world's own disk: a frame leaving the session is opened and written plain
   * into its target, and a purge takes its sealed previews.
   */
  session?: (disk: ReturnType<typeof makeMemoryFrameFiles>) => SessionPictures;
}

/** The reader of stored pictures over the world's disk: the pictures a test gives bytes (`memory.disk.set(path, { info, bytes })`) are the ones `frames.crop` reads. */
const readerOf = (memory: ReturnType<typeof makeMemoryFrameFiles>): FrameBytes => ({
  read: (source) =>
    makeMemoryTranscoder(memory).read('files' in source ? source.files.image.win : source.path.win),
});

/** The frame actions over fakes with `frames` stored, and the levers a test pulls. */
export const setupMove = (frames: Frame[], options: Options = {}) => {
  const clock = makeFixedClock('2026-10-18T09:00:00.000Z');
  const ids = makeSequentialIds();
  const projects = makeMemoryProjects();
  for (const one of [A, B, C, SESSION]) {
    projects.insert(one);
  }
  const threads = makeMemoryThreads();
  threads.insert(MAIN_A);
  threads.insert(SIDE_A);
  const turns = makeMemoryTurns();
  for (const turn of [T1, T2, T3]) {
    turns.insert(turn);
  }
  const assets = makeMemoryAssets();
  const repo = makeMemoryFrames();
  const memory = makeMemoryFrameFiles();
  const bus = makeMemoryEventBus(clock);
  const journal = makeMemoryPickJournal();
  const importLock = makeImportLock();
  const keeps = makeMemoryKeepJournal();
  const warnings: { message: string; details: Record<string, unknown> }[] = [];
  const state = { files: memory as FrameFiles, frames: repo as FrameRepository };
  const files: FrameFiles = new Proxy(memory, {
    get: (target, key, receiver) =>
      Reflect.get(key in state.files ? state.files : target, key, receiver) as unknown,
  });
  const rows: FrameRepository = new Proxy(repo, {
    get: (target, key, receiver) =>
      Reflect.get(key in state.frames ? state.frames : target, key, receiver) as unknown,
  });
  for (const frame of frames) {
    repo.insert(frame, { asMain: isMainFrame(frame) });
    memory.addImage(frame.files.image.win, INFO);
    memory.disk.set(frame.files.sidecar.win, { text: `{"id":"${frame.id}","old":true}` });
  }
  const session = options.session?.(memory);
  const actions = makeFrameActions({
    frames: rows,
    files,
    journal,
    assets,
    projects,
    bus,
    clock,
    thumbsDir: 'E:\\data\\cache\\thumbs',
    workspaces: makeMemoryWorkspaces([SESSION_WORKSPACE]),
    trash: FAKE_TRASH_PLACES,
    ids,
    session,
    bytes: readerOf(memory),
    relocation: {
      turns,
      ensureThread: makeEnsureThread({ threads, projects, ids, clock, bus }),
      importLock,
      keeps,
      framesInUse: (asked) => asked.filter((id) => options.inUse?.includes(id) === true),
      uploadAsset: makeUploadAsset({ assets, files, projects, ids, clock }),
      short: (model) => model,
      warn: (message, details) => warnings.push({ message, details }),
    },
  });
  return {
    ...actions,
    repo,
    memory,
    state,
    bus,
    journal,
    turns,
    threads,
    importLock,
    /** The record of the keeps from the anonymous session in flight (what `studio_meta` holds). */
    keeps,
    warnings,
    projects,
    assets,
    /** The clock the actions read: a test sets it between two acts. */
    clock,
    /** The session's sealed files over this world's disk, when `options.session` made them. */
    session,
  };
};

/** What `setupMove` returns. */
export type MoveWorld = ReturnType<typeof setupMove>;

/** The JSON a fake file holds, parsed; undefined when there is no text file. */
export const textOf = (world: MoveWorld, path: string): unknown => {
  const text = world.memory.disk.get(path)?.text;
  return text === undefined ? undefined : JSON.parse(text);
};
/** The turns of a project. */
export const twinsIn = (world: MoveWorld, project: Project): Turn[] =>
  world.turns.rows.filter((turn) => turn.projectId === project.id);
/** The project's `main` thread, once something made it. */
export const mainOf = (world: MoveWorld, project: Project): Thread | undefined =>
  world.threads.rows.find((thread) => thread.projectId === project.id && thread.slug === 'main');

/** Frame actions with no relocation wired, as a studio built without it has them. */
export const setupBare = () => {
  const clock = makeFixedClock('2026-10-18T09:00:00.000Z');
  return makeFrameActions({
    frames: makeMemoryFrames(),
    files: makeMemoryFrameFiles(),
    journal: makeMemoryPickJournal(),
    assets: makeMemoryAssets(),
    projects: makeMemoryProjects(),
    bus: makeMemoryEventBus(clock),
    clock,
    thumbsDir: 'E:\\thumbs',
    workspaces: makeMemoryWorkspaces(),
    trash: FAKE_TRASH_PLACES,
    ids: makeSequentialIds(),
  });
};
