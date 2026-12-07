import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

import { AppError } from '@onart/contracts';

import { forgetJobFiles } from '../comfy/forget-files.ts';
import { stageInputs } from '../comfy/stage-inputs.ts';
import { writeAtomic } from '../files/atomic-file.ts';

import { encodePng } from './png.ts';
import { parseStubPayload } from './stub-payload.ts';
import { skipRunning } from './stub-skip.ts';
import { makeStubMemory, stubPartsOf, stubPostPartsOf } from './stub-memory.ts';
import {
  previewSize,
  renderCutout,
  renderPreviewStep,
  renderStub,
  renderUpscaled,
} from './stub-render.ts';

import type { StubMemory, StubMemoryOptions } from './stub-memory.ts';
import type { CurrentJob, Sampling } from './stub-skip.ts';
import type { StubPayload } from './stub-payload.ts';
import type { EngineMemory, EnginePart, EnginePlace } from '../comfy/held-graph.ts';
import type {
  EngineFailedDetails,
  EngineInput,
  EngineJob,
  EnginePostJob,
  EngineStatus,
  MemoryPartKey,
} from '@onart/contracts';
import type { Engine, EnginePreview, EngineProgress, EngineResult } from '@onart/core';

/**
 * A failure the stub plays for a test: `ENGINE_FAILED` of a kind before step `atStep`
 * (default 1), or `ENGINE_UNAVAILABLE` before the job starts.
 */
export type StubFailure =
  | { readonly kind: EngineFailedDetails['kind']; readonly atStep?: number }
  | { readonly kind: 'unavailable' };

/** What `makeStubEngine` needs. */
interface StubEngineOptions {
  /** The engine's own folder: inputs are staged in `input\`, PNGs land in `output\`. */
  readonly engineDir: string;
  /** How long each phase and step takes (default 0: the job still yields between steps). */
  readonly stepMs?: number;
  /**
   * Awaited after each sampler step (its progress and preview already out) and before the next one: a test holds a job
   * `running` at a chosen step and lets it go, in place of a `stepMs` wait it would have to race. An abort ends the wait
   * at once as `CANCELLED`.
   */
  readonly afterStep?: (step: number) => Promise<void>;
  /** Picks a failure to play for a job, or undefined to run it (tests flip it at will). */
  readonly fail?: (job: EngineJob | EnginePostJob) => StubFailure | undefined;
  /** The parts' registry: load time, parts starting out of memory, a failing load. */
  readonly memory?: StubMemoryOptions;
}

const KIND = 'stub';
/** The pseudo node ids of the stub's three stages, as a ComfyUI graph would name them. */
const NODES = { load: 'load', sample: 'sample', save: 'save' } as const;
/** The steps a stub post-processing job reports (a real upscale reports tiles). */
const POST_STEPS = 4;

const cancelled = (): AppError => new AppError('CANCELLED', 'the job was cancelled');

/** Waits for `held` (a test's hold on a step); an abort ends the wait at once as `CANCELLED`. */
const holdOr = async (held: Promise<void>, signal: AbortSignal): Promise<void> => {
  const { promise, reject } = Promise.withResolvers<never>();
  const onAbort = (): void => {
    reject(cancelled());
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    await Promise.race([held, promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
};

/** Waits one stub tick; an abort ends the wait at once as `CANCELLED`. */
const tick = async (ms: number, signal: AbortSignal): Promise<void> => {
  try {
    await delay(ms, undefined, { signal });
  } catch {
    throw cancelled();
  }
};

const played = (failure: StubFailure): AppError =>
  failure.kind === 'unavailable'
    ? new AppError('ENGINE_UNAVAILABLE', 'the stub engine plays unavailable')
    : new AppError('ENGINE_FAILED', `the stub engine plays a failure (${failure.kind})`, {
        details: { kind: failure.kind, node: NODES.sample, nodeType: 'StubSampler' },
      });

/** Every image the payload names must be one of the job's staged inputs. */
const checkInputs = (payload: StubPayload, job: EngineJob): void => {
  const staged = new Set(job.inputs.map((input) => input.name));
  const named = [
    ...payload.refs,
    ...(payload.init === undefined ? [] : [payload.init.image]),
    ...(payload.mask === undefined ? [] : [payload.mask]),
    ...Object.values(payload.images ?? {}).flat(),
  ];
  const missing = named.find((name) => !staged.has(name));
  if (missing !== undefined) {
    throw new AppError('ENGINE_FAILED', `the stub job names ${missing}, which is not staged`, {
      details: { kind: 'other', node: NODES.load },
    });
  }
};

/**
 * What a session job's inputs must be: their bytes, in memory. The stub keeps nothing of them, as the real engine
 * keeps them in its memory; a missing one is the fault a real engine would show, so a test of core's filling sees it here.
 */
const requireBytes = (inputs: readonly EngineInput[]): void => {
  const missing = inputs.find((input) => input.bytes === undefined);
  if (missing !== undefined) {
    throw new AppError('INVALID_INPUT', `the session input ${missing.name} carries no bytes`);
  }
};

/** The job's deterministic picture (the same payload always gives the same bytes). */
const renderPng = (payload: StubPayload): Uint8Array =>
  encodePng(payload.width, payload.height, renderStub(payload));

/** Writes the job's picture to `output\<payload.output>_00001_.png`, atomically. */
const savePng = async (engineDir: string, payload: StubPayload): Promise<string> => {
  const path = join(engineDir, 'output', ...payload.output.split('/')) + '_00001_.png';
  await writeAtomic(path, renderPng(payload));
  return path;
};

interface StubState {
  running: boolean;
  busy: boolean;
  current: CurrentJob | undefined;
  /** The model id "in VRAM": the last job's `payload.model`, until `free` or `stop`. */
  loaded: string | undefined;
  /** The parts the stub holds. */
  readonly memory: StubMemory;
}

/**
 * The stub's live preview of one step: a PNG of the job's own picture at a long side of 256 px or
 * less, pixelated and greyed by how far the steps are (`renderPreviewStep`). The base picture is painted once.
 */
const makePreviewer = (payload: StubPayload): ((step: number) => EnginePreview) => {
  const size = previewSize(payload);
  let base: Uint8ClampedArray | undefined;
  return (step) => {
    base ??= renderStub(payload, size);
    const pixels = renderPreviewStep(base, size, step / payload.steps);
    return { mime: 'image/png', bytes: encodePng(size.width, size.height, pixels) };
  };
};

/** A failure the stub plays in the sampler (the `unavailable` kind is played before the job starts). */
type PlayedFailure = Exclude<StubFailure, { readonly kind: 'unavailable' }>;

/** What a run hands the stub: the abort signal and where progress and previews go. */
interface RunHooks {
  readonly signal: AbortSignal;
  readonly afterStep: StubEngineOptions['afterStep'];
  readonly onProgress: (progress: EngineProgress) => void;
  readonly onPreview: ((preview: EnginePreview) => void) | undefined;
}

/** Throws the failure the stub plays when `step` is the one it was asked to fail at (default the first). */
const failAt = (failure: PlayedFailure | undefined, step: number): void => {
  if (failure !== undefined && step === (failure.atStep ?? 1)) {
    throw played(failure);
  }
};

/** Hands `onPreview` the preview of `step`, unless nobody listens or the job was aborted. */
const previewStep = (
  hooks: RunHooks,
  previewOf: ((step: number) => EnginePreview) | undefined,
  step: number,
): void => {
  if (previewOf !== undefined && !hooks.signal.aborted) {
    hooks.onPreview?.(previewOf(step));
  }
};

/**
 * The sampler stage: per step, a failure to play, then its progress, then the step's preview (as ComfyUI does; when someone
 * listens and the job was not aborted), then one stub tick. A skip (`sampling.stopAt`) ends the stage at the end of that step.
 * Answers the steps it ran.
 */
const sample = async (
  payload: StubPayload,
  failure: PlayedFailure | undefined,
  stepMs: number,
  run: { hooks: RunHooks; sampling: Sampling },
): Promise<number> => {
  const { hooks, sampling } = run;
  const { signal, onProgress, onPreview, afterStep } = hooks;
  const previewOf = onPreview === undefined ? undefined : makePreviewer(payload);
  for (let step = 1; step <= payload.steps; step += 1) {
    failAt(failure, step);
    onProgress({
      phase: 'running',
      node: NODES.sample,
      nodeType: 'StubSampler',
      step,
      steps: payload.steps,
      skippable: true,
    });
    previewStep(hooks, previewOf, step);
    await tick(stepMs, signal);
    sampling.done = step;
    if (afterStep !== undefined) {
      await holdOr(afterStep(step), signal);
    }
    if (sampling.stopAt !== undefined && step >= sampling.stopAt) {
      return step;
    }
  }
  return payload.steps;
};

/**
 * What every generation-shaped run starts with: the clock, the pace, the failure to play (an `unavailable` one is
 * thrown at once), the engine marked running and the payload read.
 */
const begin = (options: StubEngineOptions, state: StubState, job: EngineJob) => {
  const started = performance.now();
  const stepMs = options.stepMs ?? 0;
  const failure = options.fail?.(job);
  if (failure?.kind === 'unavailable') {
    throw played(failure);
  }
  state.running = true;
  return { started, stepMs, failure, payload: parseStubPayload(job.payload) };
};

/**
 * The first phases of every run: reports `queued`, then `loading` when another model is "loaded", each taking `stepMs`,
 * and makes `model` the loaded one. True when it already was (the loading phase is skipped).
 */
const loadStubModel = async (
  state: StubState,
  model: string,
  { stepMs, hooks }: { stepMs: number; hooks: RunHooks },
): Promise<boolean> => {
  const { signal, onProgress } = hooks;
  onProgress({ phase: 'queued' });
  await tick(stepMs, signal);
  const cached = state.loaded === model;
  if (!cached) {
    onProgress({ phase: 'loading', node: NODES.load, nodeType: 'StubLoader' });
    await tick(stepMs, signal);
    state.loaded = model;
  }
  return cached;
};

/**
 * Queued → loading (only when another model is loaded) → running step by step → saved. Before each
 * step's progress it hands `onPreview` that step's preview, unless the job was aborted.
 */
const runJob = async (
  options: StubEngineOptions,
  state: StubState,
  job: EngineJob,
  hooks: RunHooks,
): Promise<EngineResult> => {
  const { signal } = hooks;
  const { started, stepMs, failure, payload } = begin(options, state, job);
  checkInputs(payload, job);
  if (job.session === true) {
    requireBytes(job.inputs);
  } else {
    await stageInputs(job.inputs, join(options.engineDir, 'input'));
  }
  await state.memory.admit(stubPartsOf(job), signal);
  const cached = await loadStubModel(state, payload.model, { stepMs, hooks });
  const sampling: Sampling = { done: 0, steps: payload.steps, stopAt: undefined };
  if (state.current !== undefined) {
    state.current.sampling = sampling;
  }
  const stepsDone = await sample(payload, failure, stepMs, { hooks, sampling });
  if (state.current !== undefined) {
    delete state.current.sampling; // decoding and the save: no sampler pass is on
  }
  if (signal.aborted) {
    throw cancelled();
  }
  const done = {
    cachedNodes: cached ? [NODES.load] : [],
    durationMs: Math.round(performance.now() - started),
    ...(stepsDone < payload.steps ? { skipped: { stepsDone, stepsTotal: payload.steps } } : {}),
  };
  if (job.session === true) {
    return { outputs: [], picture: renderPng(payload), ...done }; // in memory, no file
  }
  const path = await savePng(options.engineDir, payload);
  return { outputs: [{ node: NODES.save, path, folder: 'output' }], ...done };
};

/**
 * A warm-up (`system.load`): the stub's way to "load a model into VRAM". Reports queued, then loading
 * (only when another model is "loaded"), waits `stepMs` in each phase so a test world can show the busy state, plays
 * a chosen failure after the load, and writes no file. Afterwards `payload.model` is the model "in VRAM".
 */
const runWarm = async (
  options: StubEngineOptions,
  state: StubState,
  job: EngineJob,
  hooks: RunHooks,
): Promise<EngineResult> => {
  const { started, stepMs, failure, payload } = begin(options, state, job);
  const cached = await loadStubModel(state, payload.model, { stepMs, hooks });
  if (failure !== undefined) {
    throw played(failure);
  }
  return {
    outputs: [],
    cachedNodes: cached ? [NODES.load] : [],
    durationMs: Math.round(performance.now() - started),
  };
};

/** The post-processed PNG of a job: a deterministic picture of the target size, derived from the source's hash. */
const renderPostPng = (job: EnginePostJob): Uint8Array => {
  const { width, height } = job.target;
  const render = job.kind === 'cutout' ? renderCutout : renderUpscaled;
  return encodePng(width, height, render(job.input.sha256, width, height));
};

/** Writes the post-processed PNG like `savePng`: `output\\onart\\<jobId>_00001_.png`, atomically. */
const savePostPng = async (engineDir: string, job: EnginePostJob): Promise<string> => {
  const path = join(engineDir, 'output', 'onart', `${job.jobId}_00001_.png`);
  await writeAtomic(path, renderPostPng(job));
  return path;
};

/**
 * A post-processing job, the stub's own way: stage the source, report
 * queued → loading → `POST_STEPS` running steps, honour the abort at each, play a chosen
 * failure, and write a deterministic PNG of the target size derived from the source's hash.
 */
const runPost = async (
  options: StubEngineOptions,
  state: StubState,
  job: EnginePostJob,
  run: { signal: AbortSignal; onProgress: (progress: EngineProgress) => void },
): Promise<EngineResult> => {
  const started = performance.now();
  const { signal, onProgress } = run;
  const stepMs = options.stepMs ?? 0;
  const failure = options.fail?.(job);
  if (failure?.kind === 'unavailable') {
    throw played(failure);
  }
  state.running = true;
  if (job.session === true) {
    requireBytes([job.input]);
  } else {
    await stageInputs([job.input], join(options.engineDir, 'input'));
  }
  await state.memory.admit(stubPostPartsOf(job), signal);
  onProgress({ phase: 'queued' });
  await tick(stepMs, signal);
  onProgress({ phase: 'loading', node: NODES.load, nodeType: 'StubUpscaleLoader' });
  await tick(stepMs, signal);
  for (let step = 1; step <= POST_STEPS; step += 1) {
    if (failure !== undefined && step === (failure.atStep ?? 1)) {
      throw played(failure);
    }
    onProgress({
      phase: 'running',
      node: NODES.sample,
      nodeType: 'StubUpscaler',
      step,
      steps: POST_STEPS,
    });
    await tick(stepMs, signal);
  }
  if (signal.aborted) {
    throw cancelled();
  }
  const done = { cachedNodes: [], durationMs: Math.round(performance.now() - started) };
  if (job.session === true) {
    return { outputs: [], picture: renderPostPng(job), ...done }; // in memory, no file
  }
  const path = await savePostPng(options.engineDir, job);
  return { outputs: [{ node: NODES.save, path, folder: 'output' }], ...done };
};

/** One job at a time on the stub: a second concurrent call is a `CONFLICT`. */
const exclusive = async <T>(
  state: StubState,
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> => {
  if (signal.aborted) {
    throw cancelled();
  }
  if (state.busy) {
    throw new AppError('CONFLICT', 'the stub engine runs one job at a time');
  }
  state.busy = true;
  try {
    return await work();
  } finally {
    state.busy = false;
  }
};

/**
 * The stub `Engine`: no GPU, no process. It reads `stub/1`
 * payloads (the stub adapter's), stages inputs like ComfyEngine (`input\` by sha256, else
 * `INVALID_INPUT`), reports `queued`, `loading` (when another model is "loaded") and
 * `running` with step / steps, honours the abort signal at every step (`CANCELLED`), plays
 * failures chosen by `options.fail`, and writes one deterministic PNG to
 * `output\<payload.output>_00001_.png` (the same payload always gives the same bytes). One
 * job at a time: a second concurrent `run` is a `CONFLICT`. `postProcess` does a
 * post-processing procedure its own way: no pixels are read, a deterministic PNG of the target
 * size comes from the source's hash, with queued / loading / four running steps reported, and no previews.
 * A job marked `session` (the anonymous session's) stages nothing (its inputs must carry their bytes) and writes
 * nothing: the same PNG comes back as `EngineResult.picture`.
 * A generation hands `onPreview` a PNG after each step's progress (`makePreviewer`). A job marked `warm`
 * (`system.load`) only "loads" its model: queued and loading, `stepMs` each, no step, no file, no preview.
 * Model parts (`stub-memory.ts`): a run holds its model part (refused `not-loaded` when `memory.startAbsent`
 * and the part is not held); `free` and `stop` drop every part.
 */
export const makeStubEngine = (options: StubEngineOptions): Engine => {
  const state: StubState = {
    running: false,
    busy: false,
    current: undefined,
    loaded: undefined,
    // a crash while a part loads stops the engine: nothing is loaded and the next job starts it again
    memory: makeStubMemory(options.memory ?? {}, () => {
      state.running = false;
      state.loaded = undefined;
    }),
  };
  return {
    kind: KIND,
    ensureRunning: () => {
      state.running = true;
      return Promise.resolve();
    },
    parts: (job: EngineJob | EnginePostJob): EnginePart[] => {
      const parts = !('payload' in job)
        ? stubPostPartsOf(job)
        : job.engine === KIND
          ? stubPartsOf(job)
          : [];
      state.memory.register(parts);
      return parts;
    },
    // a memory act takes the engine's one prompt slot, as ComfyUI's memory prompt does: beside a job it is a `CONFLICT`
    hold: (parts: readonly EnginePart[], place: EnginePlace, signal: AbortSignal) =>
      exclusive(state, signal, () => state.memory.hold(parts, place, signal)),
    offload: (keys: readonly MemoryPartKey[]) =>
      exclusive(state, new AbortController().signal, () => {
        state.memory.offload(keys);
        return Promise.resolve();
      }),
    release: (keys: readonly MemoryPartKey[]) =>
      exclusive(state, new AbortController().signal, () => {
        state.memory.release(keys);
        return Promise.resolve();
      }),
    memory: (): Promise<EngineMemory> => Promise.resolve(state.memory.memory()),
    run: (job, signal, onProgress, onPreview) =>
      exclusive(state, signal, () => {
        if (job.engine !== KIND) {
          throw new AppError('INTERNAL', `a "${job.engine}" job was sent to the stub engine`);
        }
        const hooks = { signal, onProgress, onPreview, afterStep: options.afterStep };
        if (job.warm === true) {
          return runWarm(options, state, job, hooks);
        }
        state.current = { jobId: job.jobId };
        return runJob(options, state, job, hooks).finally(() => {
          state.current = undefined;
        });
      }),
    skip: (jobId) => Promise.try(() => skipRunning(state.current, jobId)),
    postProcess: (job, signal, onProgress) =>
      exclusive(state, signal, () => runPost(options, state, job, { signal, onProgress })),
    free: () => {
      state.loaded = undefined;
      state.memory.clear();
      return Promise.resolve();
    },
    stop: () => {
      state.running = false;
      state.loaded = undefined;
      state.memory.clear();
      return Promise.resolve();
    },
    // no history: only the files a job left under the engine folder
    forget: (trace) => forgetJobFiles(options.engineDir, trace),
    state: (): EngineStatus => ({
      kind: KIND,
      state: state.running ? 'ready' : 'stopped',
      model: state.loaded ?? null,
    }),
  };
};
