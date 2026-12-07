import { describe, expect, it } from 'vitest';

import { makeEngineRegistry } from '../../engines/index.ts';
import { makeJobTracker } from '../../queue/index.ts';
import { makeFakeAdapter, makeFakeEngine, makeMemoryJobs } from '../../testing/index.ts';
import { A, MAIN_A, SESSION } from '../../testing/move-world.ts';
import {
  markedJob,
  markedPicture,
  MARKER,
  readableOn,
  SESSION_THREAD,
  setupSession,
} from '../../testing/session-world.ts';
import { makeRefBytes } from '../../frames/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeRunJob } from './run-job.ts';

import type { JobRecord } from '../../queue/index.ts';
import type { Project, ResolvedImage, ResolvedJob, Thread } from '@onart/contracts';

const PICTURE = markedPicture('-result');

/** A queued job of `project` over the session's fakes, a fake engine behind it, and the use case that runs it. */
const setup = () => {
  const w = setupSession();
  w.threads.insert(SESSION_THREAD);
  w.threads.insert(MAIN_A);
  const jobs = makeMemoryJobs();
  const engine = makeFakeEngine('fake', {
    writeOutput: (path) => {
      w.files.addImage(path, { sha256: path, format: 'png', width: 512, height: 512 });
    },
    picture: () => PICTURE,
  });
  const runJob = makeRunJob({
    jobs,
    tracker: makeJobTracker({ jobs, bus: w.bus, clock: w.clock }),
    adapters: makeAdapterRegistry([makeFakeAdapter()]),
    engines: makeEngineRegistry([{ engine, version: 'fake 1', lock: 'lock.fake', usesGpu: false }]),
    projects: w.projects,
    threads: w.threads,
    saveFrame: w.saveFrame,
    bus: w.bus,
    clock: w.clock,
    leavesNoTrace: (projectId) => projectId === SESSION.id,
    inputBytes: makeRefBytes({ frames: w.frames, assets: w.assets, frameBytes: w.frameBytes }),
    onUnexpected: (_id, error) => {
      throw error;
    },
  });
  /** Queues the job of `project` and runs it to its end; answers its frame. */
  const run = async (
    project: Project,
    thread: Thread,
    refs: ResolvedImage[] = [],
    more: Partial<Pick<ResolvedJob, 'init' | 'mask'>> = {},
  ) => {
    const record: JobRecord = {
      job: {
        id: 'job_aaaaaaaaaa',
        turnId: 'trn_ssssssssss',
        projectId: project.id,
        threadId: thread.id,
        author: 'user',
        model: 'fake-model',
        mode: 't2i',
        seed: 201,
        state: 'queued',
        priority: 10,
        attempts: 0,
        createdAt: '2026-10-18T12:00:00.000Z',
      },
      resolved: markedJob({ refs, ...more }),
      key: 'k'.repeat(64),
      warnings: [],
    };
    jobs.insert(record);
    await runJob(record.job.id, new AbortController().signal);
    const done = jobs.findById(record.job.id);
    return { state: done?.state, frame: w.frames.findById(done?.frameId ?? 'frm_0000000000') };
  };
  return { w, engine, run };
};

describe('a job of the anonymous session on its engine', () => {
  it('runs marked session, gets the picture back in memory and files it sealed, with no plain file anywhere', async () => {
    const { w, engine, run } = setup();

    const { state, frame } = await run(SESSION, SESSION_THREAD);

    expect(state).toBe('done');
    expect(engine.calls.runs.map((job) => job.session)).toEqual([true]);
    expect(frame?.files.image.win).toBe(frame?.files.sidecar.win);
    expect(frame === undefined ? undefined : await w.frameBytes.read(frame)).toEqual(PICTURE);
    expect(readableOn(w.files.disk, MARKER)).toEqual([]);
    expect([...w.files.disk.keys()].some((path) => path.includes('engine'))).toBe(false);
  });

  it('hands the engine the opened bytes of every input, since the ref is sealed on disk', async () => {
    const { w, engine, run } = setup();
    const photo = markedPicture('-ref');
    const ref = await w.save({ bytes: photo });
    const image: ResolvedImage = {
      ref: ref.id,
      sha256: ref.imageSha256,
      path: ref.files.image.win,
      width: 512,
      height: 512,
    };

    await run(SESSION, SESSION_THREAD, [image]);

    expect(engine.calls.runs[0]?.inputs.map((input) => input.bytes)).toEqual([photo]);
  });

  it('hands the engine the opened bytes of the base and the mask of an inpaint too', async () => {
    const { w, engine, run } = setup();
    const imageOf = async (
      suffix: string,
    ): Promise<{ image: ResolvedImage; bytes: Uint8Array }> => {
      const bytes = markedPicture(suffix);
      const frame = await w.save({ bytes });
      const image: ResolvedImage = {
        ref: frame.id,
        sha256: frame.imageSha256,
        path: frame.files.image.win,
        width: 512,
        height: 512,
      };
      return { image, bytes };
    };
    const base = await imageOf('-base');
    const mask = await imageOf('-mask');

    await run(SESSION, SESSION_THREAD, [], { init: base.image, mask: mask.image });

    expect(engine.calls.runs[0]?.inputs.map((input) => input.bytes)).toEqual([
      base.bytes,
      mask.bytes,
    ]);
  });

  it('leaves a job of a normal project as it was: no mark, no bytes, the engine’s file moved in', async () => {
    const { w, engine, run } = setup();

    const { state, frame } = await run(A, MAIN_A);

    expect(state).toBe('done');
    expect(engine.calls.runs[0]?.session).toBeUndefined();
    expect(frame?.files.image.win).not.toBe(frame?.files.sidecar.win);
    expect(w.files.disk.get(frame?.files.image.win ?? '')?.info).toBeDefined();
  });
});
