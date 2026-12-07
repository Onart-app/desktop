import {
  fakeImageBytes,
  makeFixedClock,
  makeMemoryAssets,
  makeMemoryEventBus,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeMemoryProjects,
  makeMemorySessionFolders,
  makeMemorySessionKey,
  makeMemoryThreads,
  makeMemoryTranscoder,
  makeMemoryTurns,
  makeMemoryWorkspaces,
  makeSequentialIds,
} from './index.ts';
import { A, SESSION, SESSION_WORKSPACE } from './move-world.ts';
import {
  makeFrameBytes,
  makeImportFrames,
  makeImportLock,
  makeSaveFrame,
  makeSessionPictures,
  makeUploadAsset,
} from '../frames/index.ts';
import { makeEnsureThread } from '../threads/index.ts';

import type { Frame, ResolvedJob, Thread } from '@onart/contracts';

/** A word the session's prompts, file names and pictures carry: it must never lie readable on a disk. */
export const MARKER = 'purple-lighthouse-marker';

/** The thread of the session's turns. */
export const SESSION_THREAD: Thread = {
  id: 'thr_ssssssssss',
  projectId: SESSION.id,
  slug: 'main',
  createdAt: '2026-10-16T11:00:00.000Z',
};

/** A job whose prompt holds the marker. */
export const markedJob = (over: Partial<ResolvedJob> = {}): ResolvedJob => ({
  jobId: 'job_aaaaaaaaaa',
  model: 'fake-model',
  adapterVersion: '1.0.0',
  mode: 't2i',
  profile: 'standard',
  prompt: `a ${MARKER}`,
  promptResolved: `a ${MARKER}`,
  negative: '',
  seed: 201,
  width: 512,
  height: 512,
  steps: 10,
  cfg: 1,
  transparent: false,
  refs: [],
  loras: [],
  ...over,
});

/** A fake picture whose bytes carry the marker. */
export const markedPicture = (salt = ''): Uint8Array =>
  fakeImageBytes({ width: 512, height: 512, salt: `${MARKER}${salt}` });

/** The session's sealed files over a fake `disk`, with an open key: what a world hands the use cases that seal and open them. */
export const sealedFilesOver = (disk: ReturnType<typeof makeMemoryFrameFiles>) => {
  const key = makeMemorySessionKey();
  key.open();
  const workspaces = makeMemoryWorkspaces([SESSION_WORKSPACE]);
  const folders = makeMemorySessionFolders();
  const transcoder = makeMemoryTranscoder(disk);
  const pictures = makeSessionPictures({ key, workspaces, folders, transcoder, files: disk });
  return { key, workspaces, folders, transcoder, pictures };
};

/** The anonymous session over fakes: its sealed files, the readers and writers that use them, and a normal project `A` beside. */
export const setupSession = () => {
  const clock = makeFixedClock('2026-10-18T12:00:00.000Z');
  const ids = makeSequentialIds();
  const bus = makeMemoryEventBus(clock);
  const files = makeMemoryFrameFiles();
  const { key, workspaces, folders, transcoder, pictures } = sealedFilesOver(files);
  const projects = makeMemoryProjects();
  projects.insert(A);
  projects.insert(SESSION);
  const frameBytes = makeFrameBytes({ transcoder, projects, workspaces, session: pictures });
  const frames = makeMemoryFrames();
  const assets = makeMemoryAssets();
  const threads = makeMemoryThreads();
  const turns = makeMemoryTurns();
  const base = { frames, files, ids, clock };
  const saveFrame = makeSaveFrame({ ...base, session: pictures });
  const importFrames = makeImportFrames({
    ...base,
    turns,
    threads,
    ensureThread: makeEnsureThread({ threads, projects, ids, clock, bus }),
    projects,
    bus,
    lock: makeImportLock(),
    session: pictures,
  });
  const uploadAsset = makeUploadAsset({
    assets,
    files,
    projects,
    ids,
    clock,
    session: pictures,
  });
  /** Saves a job's picture into the session's project (or `A`) the way `run-job` does. */
  const save = (
    picture: { outputPath: string } | { bytes: Uint8Array },
    into: { project: typeof SESSION; thread: Thread } = {
      project: SESSION,
      thread: SESSION_THREAD,
    },
  ): Promise<Frame> =>
    saveFrame({
      job: markedJob(),
      key: 'k'.repeat(64),
      ...into,
      turnId: 'trn_ssssssssss',
      author: 'user',
      short: 'fake',
      engineVersion: 'fake 1',
      warnings: [],
      timings: { queueMs: 0, runMs: 1 },
      ...picture,
    });
  return {
    clock,
    ids,
    files,
    transcoder,
    key,
    workspaces,
    projects,
    folders,
    pictures,
    frameBytes,
    frames,
    assets,
    threads,
    turns,
    bus,
    saveFrame,
    save,
    importFrames,
    uploadAsset,
  };
};

/** The paths on a fake disk whose bytes or text hold `marker` as plain content. */
export const readableOn = (
  disk: ReadonlyMap<string, { bytes?: Uint8Array; text?: string }>,
  marker: string,
): string[] => {
  const needle = new TextEncoder().encode(marker);
  const holds = (bytes: Uint8Array): boolean =>
    bytes.some((_, at) => needle.every((byte, index) => bytes[at + index] === byte));
  return [...disk]
    .filter(([, file]) =>
      file.bytes === undefined ? file.text?.includes(marker) === true : holds(file.bytes),
    )
    .map(([path]) => path);
};
