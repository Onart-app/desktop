import { promptLine, ThreadSchema, TurnSchema } from '@onart/contracts';

import { fakeMemory } from './fake-memory.ts';
import { fakeMore } from './fake-queue-more.ts';
import { refuseOnce } from './fake-refusal.ts';
import { fakeId, fakeJob, makeFakeGallery } from './fake-gallery.ts';

import type { StudioClient } from '../shared/api/index.ts';
import type { FakeGallery } from './fake-gallery.ts';
import type { FakeMoreInput } from './fake-queue-more.ts';
import type {
  Author,
  EngineStatus,
  GpuStatus,
  Job,
  JobId,
  JobState,
  LlmTask,
  MemoryLoadInput,
  MemoryUnloadInput,
  ModelMemory,
  QueueClearResult,
  QueueStatus,
  Turn,
  TurnListEntry,
  TurnListItem,
} from '@onart/contracts';

let turnSerial = 500;

/**
 * A call to the local LLM as `queue.status` lists it: a waiting prompt-helper call of the user by
 * default; `startedAt` is set for a state other than `waiting` unless the test gives one.
 */
export function fakeLlmTask(over: Partial<LlmTask> = {}): LlmTask {
  const state = over.state ?? 'waiting';
  return {
    id: 'llm_0000000001',
    kind: 'prompt',
    state,
    label: 'make it warmer',
    author: 'user',
    createdAt: '2026-10-17T10:00:00.000Z',
    ...(state === 'waiting' ? {} : { startedAt: '2026-10-17T10:00:01.000Z' }),
    ...over,
  };
}

/** What `jobs.cancel` received: one job, or every job of a turn. */
export type FakeCancelInput = { id: string } | { turnId: string };

/** A turn the fake queue holds: its jobs, its full record (`threads.get`) and its summary (`turns.list`, generation turns only). */
export interface QueuedTurn {
  turn: Turn;
  jobs: Job[];
  summary: TurnListItem | null;
}

/** What `addTurn` takes; everything but the project has a default. */
export interface AddTurnOptions {
  projectId: string;
  author?: Author;
  prompt?: string;
  /** A post-processing turn (`upscale-2048`, `cutout`) has no summary in `turns.list`. */
  postprocess?: 'upscale-2048' | 'cutout';
  /** The state of each job, one job per entry (`['running', 'queued', 'queued']`); `['queued']` by default. */
  states?: JobState[];
  priority?: number;
  /** Minutes after 10:00: the job's age, so a test can order turns. */
  minute?: number;
  model?: string;
  /** Leave the turn out of `turns.list` (its summary is not on the first page, so a row falls back to the model). */
  hidden?: boolean;
}

/** A fake gallery that also serves the queue: cancel, pause, resume, `llm.cancel`, `system.free` / `system.load`, `threads.get` and the status events. */
export interface FakeQueue {
  gallery: FakeGallery;
  client: StudioClient;
  /** The inputs of `jobs.cancel`, the number of `queue.pause` / `queue.resume` calls and the ids `llm.cancel` got. */
  calls: {
    cancel: FakeCancelInput[];
    /** The input of each `generate.more` call. */
    more: FakeMoreInput[];
    /** The id of each `jobs.skip` call. */
    skip: string[];
    pause: number;
    resume: number;
    threadsGet: string[];
    llmCancel: string[];
    /** The input of each `memory.load` call, and of each `memory.unload` call. */
    load: MemoryLoadInput[];
    unload: MemoryUnloadInput[];
    /** The key of each `memory.cancel` call. */
    memoryCancel: string[];
    /** How many times `memory.status` was read. */
    memoryStatus: number;
  };
  /** Every turn added, oldest first. */
  turns: QueuedTurn[];
  /** Adds a turn with its jobs and sends `turn.created` and a `job.updated` for each job. */
  addTurn: (options: AddTurnOptions) => QueuedTurn;
  /** Changes the queue in `system.status` and sends `queue.status`. */
  setQueue: (patch: Partial<QueueStatus>) => void;
  /** Changes the model memory `memory.status` answers with and sends `memory.changed`. */
  setMemory: (patch: Partial<ModelMemory>) => void;
  /** The model memory as `memory.status` answers it now (`memory.load` and `memory.unload` change it). */
  memory: ModelMemory;
  /** Changes the engine in `system.status` and sends `engine.status`. */
  setEngine: (patch: Partial<EngineStatus>) => void;
  /** Sets the GPU in `system.status` and sends `gpu.status`. */
  setGpu: (gpu: GpuStatus) => void;
  /** Replaces what a job is in (its state, its progress) and sends `job.updated`. */
  setJob: (id: JobId, patch: Record<string, unknown>) => void;
  /** Makes `jobs.cancel` stop nothing, as when the jobs finished a moment ago. */
  cancelFindsNothing: boolean;
  /** The next `jobs.skip` is refused `CONFLICT` with this reason (once); null lets it through. */
  skipRefusal: string | null;
}

const LIVE: readonly JobState[] = ['queued', 'waiting_gpu', 'starting', 'running'];

/** The thread of a project, by the same rule the fake studio's `threads.ensure` uses. */
const threadOf = (projectId: string): string =>
  fakeId('thr', Number(projectId.slice(-10).replaceAll(/\D/g, '')) || 1);

/** The jobs, the full turn and the `turns.list` summary of what `options` describe. */
function buildTurn(options: AddTurnOptions): QueuedTurn {
  turnSerial += 1;
  const turnId = fakeId('trn', turnSerial) as Turn['id'];
  const threadId = threadOf(options.projectId);
  const author = options.author ?? 'user';
  const model = options.model ?? 'stub';
  const createdAt = `2026-10-17T10:${String(options.minute ?? 0).padStart(2, '0')}:00.000Z`;
  const prompt = options.prompt ?? `prompt ${String(turnSerial)}`;
  const jobs = (options.states ?? ['queued']).map((state, index) =>
    fakeJob({
      turnId,
      projectId: options.projectId,
      threadId,
      author,
      model,
      mode: options.postprocess ?? 'txt2img',
      // a post-processing job names the frame it works on (`Job.sourceFrameId`): its queue row shows the thumbnail
      ...(options.postprocess === undefined ? {} : { sourceFrameId: fakeId('frm', 1) }),
      seed: turnSerial * 10 + index,
      state,
      priority: options.priority ?? (author === 'user' ? 10 : 5),
      // the studio names every job by its turn's first prompt line
      ...(options.postprocess === undefined && promptLine(prompt) !== ''
        ? { prompt: promptLine(prompt) }
        : {}),
      createdAt,
    }),
  );
  const base = { id: turnId, projectId: options.projectId, threadId, author, createdAt };
  const jobIds = jobs.map((job) => job.id);
  if (options.postprocess !== undefined) {
    const request = { frameId: fakeId('frm', 1), kind: options.postprocess, author };
    const turn = TurnSchema.parse({ ...base, kind: 'postprocess', jobIds, request });
    return { turn, jobs, summary: null };
  }
  const request = {
    projectId: options.projectId,
    threadId,
    author,
    model,
    mode: 'txt2img',
    prompt,
    profile: 'standard',
    seeds: jobs.map((job) => job.seed),
  };
  const turn = TurnSchema.parse({ ...base, kind: 'generate', jobIds, request });
  const summary = {
    turn: {
      id: turnId,
      kind: 'generate',
      author,
      createdAt,
      prompt,
      profile: 'standard',
      model,
      mode: 'txt2img',
      count: jobs.length,
    },
    frames: [],
    jobs: jobs.map((job) => ({ id: job.id, state: job.state })),
    notes: [],
  } as TurnListItem;
  return { turn, jobs, summary };
}

/**
 * The memory procedures over a fake queue: `memory.status` answers the queue's memory; `memory.load` moves the
 * named parts to `loaded` at once (the lane's work is not simulated; a test that needs a load in flight sets `setMemory`),
 * `memory.unload` takes them out of memory, `memory.cancel` records the key. The calls are recorded on `calls`.
 */
function memoryProcedures(queue: FakeQueue) {
  const setParts = (keys: readonly string[] | 'all', state: 'loaded' | 'absent') => {
    queue.setMemory({
      parts: queue.memory.parts.map((part) =>
        keys === 'all' || keys.includes(part.key)
          ? { ...part, state, place: state === 'loaded' ? 'vram' : null }
          : part,
      ),
    });
  };
  return {
    status: () => {
      queue.calls.memoryStatus += 1;
      return Promise.resolve(structuredClone(queue.memory));
    },
    load: (input: MemoryLoadInput) => {
      queue.calls.load.push(input);
      const keys = queue.memory.parts
        .filter((part) =>
          input.targets.some(
            (target) =>
              ('part' in target && target.part === part.key) || ('chosen' in target && part.chosen),
          ),
        )
        .map((part) => part.key);
      setParts(keys, 'loaded');
      return Promise.resolve({ started: keys, refused: [] });
    },
    unload: (input: MemoryUnloadInput) => {
      queue.calls.unload.push(input);
      const keys =
        input.targets === 'all'
          ? queue.memory.parts.map((part) => part.key)
          : queue.memory.parts
              .filter((part) =>
                (input.targets as { part?: string }[]).some((target) => target.part === part.key),
              )
              .map((part) => part.key);
      setParts(keys, 'absent');
      return Promise.resolve({ started: keys, refused: [] });
    },
    cancel: (input: { key: string }) => {
      queue.calls.memoryCancel.push(input.key);
      return Promise.resolve({ cancelled: true });
    },
  };
}

/** `queue.clear`: every job that has not started is cancelled; the answer is what the test set on `studio.clear.result`. */
function clearProcedure(queue: FakeQueue): Promise<QueueClearResult> {
  const { gallery } = queue;
  gallery.studio.clear.calls += 1;
  for (const job of gallery.jobs.filter((item) => ['queued', 'waiting_gpu'].includes(item.state))) {
    gallery.updateJob({ ...job, state: 'cancelled' });
  }
  return Promise.resolve(structuredClone(gallery.studio.clear.result));
}

/** The studio's `jobs.skip`: refuses once with `skipRefusal` when a test sets it, else answers the steps the job has done. */
function skipProcedure(
  queue: FakeQueue,
  id: string,
): Promise<{ stepsDone: number; stepsTotal: number }> {
  queue.calls.skip.push(id);
  const refused = refuseOnce(queue, 'skipRefusal');
  if (refused !== null) {
    return refused;
  }
  const progress = queue.gallery.jobs.find((job) => job.id === id)?.progress;
  return Promise.resolve({
    stepsDone: (progress?.step ?? 0) + 1,
    stepsTotal: progress?.steps ?? 1,
  });
}

/** The client's queue procedures over a fake queue: cancel, pause, resume, `system.free` / `system.load`, `threads.get`, and `turns.list` filtered by project. */
function queueProcedures(queue: FakeQueue, turnProject: ReadonlyMap<string, string>) {
  const { gallery } = queue;
  const shell = gallery.studio.client as unknown as Record<string, Record<string, unknown>>;
  const turnsList = shell.turns?.list as (input: {
    projectId: string;
    limit?: number;
    cursor?: string;
  }) => Promise<{ items: TurnListEntry[]; nextCursor: string | null }>;
  const setPaused = (paused: boolean): Promise<QueueStatus> => {
    queue.setQueue({ paused });
    return Promise.resolve(structuredClone(gallery.studio.status.queue));
  };
  return {
    turns: {
      list: async (input: { projectId: string; limit?: number; cursor?: string }) => {
        const page = await turnsList(input);
        return {
          ...page,
          items: page.items.filter(
            (item) => 'turn' in item && turnProject.get(item.turn.id) === input.projectId,
          ),
        };
      },
    },
    threads: {
      get: (input: { id: string }) => {
        queue.calls.threadsGet.push(input.id);
        const turns = queue.turns
          .map((entry) => entry.turn)
          .filter((turn) => turn.threadId === input.id);
        const thread = ThreadSchema.parse({
          id: input.id,
          projectId: turns[0]?.projectId ?? fakeId('prj', 1),
          slug: 'main',
          createdAt: '2026-10-17T10:00:00.000Z',
        });
        return Promise.resolve(structuredClone({ thread, turns }));
      },
    },
    jobs: {
      cancel: (input: FakeCancelInput) => {
        queue.calls.cancel.push(input);
        const targets = queue.cancelFindsNothing
          ? []
          : gallery.jobs.filter(
              (job) =>
                LIVE.includes(job.state) &&
                ('id' in input ? job.id === input.id : job.turnId === input.turnId),
            );
        for (const job of targets) {
          gallery.updateJob({ ...job, state: 'cancelled' });
        }
        return Promise.resolve({ cancelled: targets.map((job) => job.id) });
      },
      skip: (input: { id: string }) => skipProcedure(queue, input.id),
    },
    llm: {
      // takes a waiting or running call off the listed ones; a call that only cools down stays
      cancel: (input: { id: string }) => {
        queue.calls.llmCancel.push(input.id);
        const tasks = gallery.studio.status.queue.llm;
        const found = tasks.find((task) => task.id === input.id && task.state !== 'releasing');
        if (found !== undefined) {
          queue.setQueue({ llm: tasks.filter((task) => task !== found) });
        }
        return Promise.resolve({ cancelled: found !== undefined });
      },
    },
    queue: {
      clear: () => clearProcedure(queue),
      pause: () => {
        queue.calls.pause += 1;
        return setPaused(true);
      },
      resume: () => {
        queue.calls.resume += 1;
        return setPaused(false);
      },
    },
  };
}

/** A fake queue's call records, all empty. */
const noCalls = (): FakeQueue['calls'] => ({
  cancel: [],
  more: [],
  skip: [],
  pause: 0,
  resume: 0,
  threadsGet: [],
  llmCancel: [],
  load: [],
  unload: [],
  memoryCancel: [],
  memoryStatus: 0,
});

/**
 * Builds a `FakeQueue` on a fresh `FakeGallery`: the queue procedures the top bar's popover and the
 * pending tiles call, over the gallery's arrays, with a way to add turns and to move the queue,
 * the engine and the GPU. `gallery.studio.emit` carries the events.
 */
export function makeFakeQueue(): FakeQueue {
  const gallery = makeFakeGallery();
  const { studio } = gallery;
  let eventId = 1000;
  const send = (type: string, data: unknown): void => {
    eventId += 1;
    studio.emit({ id: eventId, type, at: '2026-10-17T10:00:00.000Z', data });
  };
  const turnProject = new Map<string, string>();
  const queue: FakeQueue = {
    gallery,
    client: studio.client,
    calls: noCalls(),
    turns: [],
    cancelFindsNothing: false,
    skipRefusal: null,
    memory: fakeMemory(),
    setMemory: (patch) => {
      queue.memory = { ...queue.memory, ...patch };
      send('memory.changed', { status: queue.memory, change: null });
    },
    addTurn: (options) => {
      const added = buildTurn(options);
      queue.turns.push(added);
      turnProject.set(added.turn.id, options.projectId);
      gallery.jobs.push(...added.jobs);
      if (added.summary !== null && options.hidden !== true) {
        gallery.turns.unshift(added.summary);
      }
      send('turn.created', added.turn);
      for (const job of added.jobs) {
        send('job.updated', job);
      }
      return added;
    },
    setQueue: (patch) => {
      studio.status = { ...studio.status, queue: { ...studio.status.queue, ...patch } };
      send('queue.status', studio.status.queue);
    },
    setEngine: (patch) => {
      studio.status = { ...studio.status, engine: { ...studio.status.engine, ...patch } };
      send('engine.status', studio.status.engine);
    },
    setGpu: (gpu) => {
      studio.status = { ...studio.status, gpu };
      send('gpu.status', gpu);
    },
    setJob: (id, patch) => {
      const job = gallery.jobs.find((item) => item.id === id);
      if (job === undefined) {
        throw new Error(`the fake queue has no job ${id}`);
      }
      gallery.updateJob({ ...job, ...patch });
    },
  };
  const shell = studio.client as unknown as Record<string, Record<string, unknown>>;
  const extra = queueProcedures(queue, turnProject);
  const memory = memoryProcedures(queue);
  studio.client = {
    ...shell,
    generate: {
      ...shell.generate,
      more: (input: FakeMoreInput) => fakeMore(gallery, queue.calls.more, input),
    },
    turns: { ...shell.turns, ...extra.turns },
    threads: { ...shell.threads, ...extra.threads },
    jobs: { ...shell.jobs, ...extra.jobs },
    queue: { ...shell.queue, ...extra.queue },
    system: { ...shell.system },
    memory: { ...shell.memory, ...memory },
    llm: { ...shell.llm, ...extra.llm },
  } as unknown as StudioClient;
  queue.client = studio.client;
  return queue;
}
