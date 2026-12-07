import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { makeEnsureThread } from '../threads/index.ts';
import {
  fakeImageBytes,
  makeFixedClock,
  makeMemoryEventBus,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeMemoryProjects,
  makeMemoryThreads,
  makeMemoryTurns,
  makeSequentialIds,
} from './index.ts';
import { makeImportFrames, makeImportLock } from '../frames/index.ts';

import type { FakeImageOptions } from './index.ts';
import type { FramesImportResult, Project, Thread } from '@onart/contracts';

export const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};
export const OTHER: Project = { ...PROJECT, id: 'prj_bbbbbbbbbb', slug: 'other', name: 'other' };
export const THREAD: Thread = {
  id: 'thr_aaaaaaaaaa',
  projectId: PROJECT.id,
  slug: 'main',
  createdAt: '2026-10-16T11:00:00.000Z',
};

/** A file of a call: the name as sent and fake picture bytes. */
export const file = (name: string, options: FakeImageOptions = {}) => ({
  name,
  bytes: fakeImageBytes(options),
});

/** An import use case over in-memory fakes, with the stores it writes to. */
export const setupImport = () => {
  const clock = makeFixedClock('2026-10-18T12:00:00.000Z');
  const ids = makeSequentialIds();
  const bus = makeMemoryEventBus(clock);
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  projects.insert(OTHER);
  const threads = makeMemoryThreads();
  threads.insert(THREAD);
  const turns = makeMemoryTurns();
  const frames = makeMemoryFrames();
  const files = makeMemoryFrameFiles();
  const lock = makeImportLock();
  const ensureThread = makeEnsureThread({ threads, projects, ids, clock, bus });
  const importFrames = makeImportFrames({
    frames,
    files,
    turns,
    threads,
    ensureThread,
    projects,
    ids,
    clock,
    bus,
    lock,
  });
  return { importFrames, frames, files, turns, threads, bus, lock, projects, ids, clock };
};

/** The frames a call added, in order. */
export const added = (result: FramesImportResult) =>
  result.items.flatMap((item) => (item.kind === 'added' ? [item.frame] : []));
