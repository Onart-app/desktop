import { createHash } from 'node:crypto';

import { AppError, MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeEngineRegistry } from '../../engines/index.ts';
import { makeResolveImages, makeSaveFrame } from '../../frames/index.ts';
import { makeLoraCatalog } from '../../loras/index.ts';
import { DEFAULT_QUEUE_SETTINGS, makeJobTracker, makeScheduler } from '../../queue/index.ts';
import { makeFakeLaneDeps } from '../../queue/testing/index.ts';
import {
  makeFakeAdapter,
  makeFakeEngine,
  makeFakeGpu,
  makeFixedClock,
  makeManualTimers,
  makeMemoryAssets,
  makeMemoryEventBus,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeMemoryJobs,
  makeMemoryLoraFiles,
  makeMemoryLoraHashCache,
  makeMemoryLoraTriggers,
  makeMemoryProjects,
  makeMemoryThreads,
  makeMemoryTurns,
  makeScriptedSeeds,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeLivePreviews } from './live-previews.ts';
import { makeRunJob } from './run-job.ts';
import { makeSubmitGeneration } from './submit-generation.ts';

import type { Engine, EnginePreview, EngineProgress } from '../../engines/index.ts';
import type { GenerationRequest, JobId, JobProgress, Project, Thread } from '@onart/contracts';

const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};
const THREAD: Thread = {
  id: 'thr_aaaaaaaaaa',
  projectId: PROJECT.id,
  slug: 'main',
  createdAt: '2026-10-16T11:00:00.000Z',
};
const REQUEST: GenerationRequest = {
  projectId: PROJECT.id,
  threadId: THREAD.id,
  model: 'fake-model',
  mode: 't2i',
  prompt: 'a yellow coin',
  seeds: [5],
};

/** The id of the i-th job a test made. */
const idOf = (jobs: { records: { job: { id: JobId } }[] }, index: number): JobId => {
  const record = jobs.records[index];
  if (record === undefined) {
    throw new Error(`no job ${String(index)}`);
  }
  return record.job.id;
};

const picture = (byte: number): EnginePreview => ({
  mime: 'image/png',
  bytes: new Uint8Array([byte]),
});
const step = (value: number, steps = 3): EngineProgress => ({
  phase: 'running',
  node: 'sample',
  step: value,
  steps,
});

/** What a scripted engine hands the run: the callbacks, the clock lever and the store to look at. */
interface Hooks {
  jobId: JobId;
  onProgress: (progress: EngineProgress) => void;
  onPreview: (preview: EnginePreview) => void;
  advance: (ms: number) => void;
  /** The revision the store holds for this job now. */
  held: () => number | undefined;
}

interface Options {
  /** Plays one attempt: previews and progress in the order a real engine sends them. */
  script: (hooks: Hooks, attempt: number) => void;
  fail?: (attempt: number) => Error | undefined;
  hold?: () => Promise<void> | undefined;
}

const setup = (options: Options) => {
  const clock = makeFixedClock('2026-10-17T12:00:00.000Z');
  const ids = makeSequentialIds();
  const bus = makeMemoryEventBus(clock);
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  const threads = makeMemoryThreads();
  threads.insert(THREAD);
  const jobs = makeMemoryJobs();
  const frames = makeMemoryFrames();
  const files = makeMemoryFrameFiles();
  const previews = makeLivePreviews(clock);
  let attempt = 0;
  const base = makeFakeEngine('fake', {
    writeOutput: (path, job) => {
      const payload = job.payload as { width: number; height: number };
      files.addImage(path, {
        sha256: createHash('sha256').update(path).digest('hex'),
        format: 'png',
        width: payload.width,
        height: payload.height,
      });
    },
    progress: [],
    ...(options.hold === undefined ? {} : { hold: options.hold }),
    fail: () => options.fail?.(attempt),
  });
  const engine: Engine = {
    ...base,
    run: (job, signal, onProgress, onPreview) => {
      attempt += 1;
      options.script(
        {
          jobId: job.jobId,
          onProgress,
          onPreview: onPreview ?? (() => undefined),
          advance: (ms) => {
            clock.set(new Date(clock.now().getTime() + ms).toISOString());
          },
          held: () => previews.get(job.jobId)?.revision,
        },
        attempt,
      );
      return base.run(job, signal, onProgress);
    },
  };
  const adapters = makeAdapterRegistry([makeFakeAdapter()]);
  const engines = makeEngineRegistry([
    { engine, version: 'fake 1', lock: 'lock.fake', usesGpu: false },
  ]);
  const tracker = makeJobTracker({ jobs, bus, clock });
  const runJob = makeRunJob({
    jobs,
    tracker,
    adapters,
    engines,
    projects,
    threads,
    saveFrame: makeSaveFrame({ frames, files, ids, clock }),
    bus,
    clock,
    previews,
    onUnexpected: () => undefined,
  });
  const scheduler = makeScheduler({
    ...makeFakeLaneDeps(),
    run: runJob,
    tracker,
    jobs,
    engines,
    engineFor: (model) => {
      const adapter = adapters.get(model);
      return adapter && engines.get(adapter.manifest.engine);
    },
    gpu: makeFakeGpu(null),
    timers: makeManualTimers(),
    clock,
    bus,
    settings: DEFAULT_QUEUE_SETTINGS,
    onError: () => undefined,
  });
  const submit = makeSubmitGeneration({
    projects,
    threads,
    turns: makeMemoryTurns(),
    jobs,
    frames,
    adapters,
    engines,
    resolveImages: makeResolveImages({ frames, assets: makeMemoryAssets() }),
    resolveLoras: makeLoraCatalog({
      files: makeMemoryLoraFiles(),
      hashes: makeMemoryLoraHashCache(),
      triggers: makeMemoryLoraTriggers(),
      folders: () => [],
    }).resolve,
    seeds: makeScriptedSeeds(100),
    ids,
    clock,
    bus,
    enqueue: scheduler.enqueue,
  });
  const settle = async (): Promise<void> => {
    while (scheduler.status().running !== null || scheduler.status().queued > 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  const reports = (): JobProgress[] =>
    bus.events.flatMap((event) =>
      event.type === 'job.updated' && event.data.progress !== undefined
        ? [event.data.progress]
        : [],
    );
  const stepsAndRevisions = (): [number | undefined, number | undefined][] =>
    reports().map((one) => [one.step, one.preview]);
  return { submit, settle, scheduler, jobs, previews, engine: base, reports, stepsAndRevisions };
};

describe('the live preview in a run', () => {
  it('merges the revision of a kept preview into the progress at once, without the bytes', async () => {
    const { submit, settle, stepsAndRevisions, reports } = setup({
      script: ({ onProgress, onPreview, advance }) => {
        onProgress(step(1)); // ComfyUI sends the progress of a step, then its preview
        onPreview(picture(1));
        advance(600);
        onProgress(step(2));
        onPreview(picture(2));
      },
    });

    await submit(REQUEST);
    await settle();

    expect(stepsAndRevisions()).toEqual([
      [1, undefined],
      [1, 1], // the new revision passes the throttle on its own
      [2, 1],
      [2, 2],
    ]);
    expect(JSON.stringify(reports())).not.toContain('bytes');
  });

  it('keeps one preview per 500 ms and numbers them from one counter', async () => {
    const seen: (number | undefined)[] = [];
    const { submit, settle, stepsAndRevisions } = setup({
      script: ({ onProgress, onPreview, advance, held }) => {
        onProgress(step(1));
        onPreview(picture(1));
        advance(100);
        onPreview(picture(2)); // too soon: lost
        seen.push(held());
        advance(500);
        onPreview(picture(3));
        seen.push(held());
        onProgress(step(3));
      },
    });

    await submit(REQUEST);
    await settle();

    expect(seen).toEqual([1, 2]); // the second kept preview is the second revision
    expect(stepsAndRevisions()).toEqual([
      [1, undefined],
      [1, 1],
      [1, 2],
      [3, 2],
    ]);
  });

  it('drops the entry when the job is done, failed, cancelled, and between retry attempts', async () => {
    const done = setup({
      script: ({ onProgress, onPreview }) => {
        onProgress(step(1));
        onPreview(picture(1));
      },
    });
    await done.submit(REQUEST);
    await done.settle();
    expect(done.jobs.records[0]?.job.state).toBe('done');
    expect(done.previews.get(idOf(done.jobs, 0))).toBeUndefined();

    const failed = setup({
      script: ({ onProgress, onPreview }) => {
        onProgress(step(1));
        onPreview(picture(1));
      },
      fail: () => new AppError('ENGINE_FAILED', 'broken', { details: { kind: 'other' } }),
    });
    await failed.submit(REQUEST);
    await failed.settle();
    expect(failed.jobs.records[0]?.job.state).toBe('failed');
    expect(failed.previews.get(idOf(failed.jobs, 0))).toBeUndefined();

    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held: (number | undefined)[] = [];
    const cancelled = setup({
      script: ({ onProgress, onPreview, held: now }) => {
        onProgress(step(1));
        onPreview(picture(1));
        held.push(now());
      },
      hold: () => gate,
    });
    await cancelled.submit(REQUEST);
    while (cancelled.engine.calls.runs.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const running = idOf(cancelled.jobs, 0);
    expect(cancelled.previews.get(running)?.revision).toBe(1); // there while it runs
    await cancelled.scheduler.stop();
    release();
    expect(cancelled.jobs.records[0]?.job.state).toBe('cancelled');
    expect(cancelled.previews.get(running)).toBeUndefined();
    expect(held).toEqual([1]);
  });

  it('gives a retried job new revisions and an empty store at the start of the second attempt', async () => {
    const atStart: (number | undefined)[] = [];
    const revisions: (number | undefined)[] = [];
    const { submit, settle, jobs } = setup({
      script: ({ onProgress, onPreview, held }, attempt) => {
        atStart.push(held());
        onProgress(step(1));
        onPreview(picture(attempt));
        revisions.push(held());
      },
      fail: (attempt) =>
        attempt === 1
          ? new AppError('ENGINE_FAILED', 'Out of memory', { details: { kind: 'oom' } })
          : undefined,
    });

    await submit(REQUEST);
    await settle();

    expect(jobs.records[0]?.job).toMatchObject({ state: 'done', attempts: 2 });
    expect(atStart).toEqual([undefined, undefined]);
    expect(revisions).toEqual([1, 2]);
  });

  it('ignores a preview that an engine sends after the run has ended', async () => {
    let late: (() => void) | undefined;
    const { submit, settle, previews, jobs } = setup({
      script: ({ onProgress, onPreview }) => {
        onProgress(step(1));
        late = () => {
          onPreview(picture(9));
        };
      },
    });

    await submit(REQUEST);
    await settle();
    late?.();

    expect(late).toBeDefined();
    expect(previews.get(idOf(jobs, 0))).toBeUndefined();
  });
});
