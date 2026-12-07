import { AppError } from '@onart/contracts';

import { executionFailure } from './comfy-errors.ts';

import type { ComfyMessage } from './comfy-messages.ts';
import type { SkipResult } from '@onart/contracts';
import type { EngineProgress } from '@onart/core';

/** A model loader node (`UNETLoader`, `CLIPLoader`, `VAELoader`, `UpscaleModelLoader`, LoRAs…). */
const LOADER = 'Loader';

/** What a finished prompt left: cached nodes and each output node's UI output. */
export interface RunEnd {
  readonly cachedNodes: string[];
  readonly executed: Map<string, unknown>;
  /** The steps the sampler ran, of the steps its pass had, when the engine announced a skip; absent when none was honoured. */
  readonly skipped?: SkipResult;
}

/** Follows one prompt's messages to its end. */
export interface RunTracker {
  handle(message: ComfyMessage): void;
  /** Ends the run with an error from outside (the socket closed, the job was cancelled). */
  fail(error: AppError): void;
  /** True once the engine began running this prompt (it only decides the "queued" report). */
  started(): boolean;
  /** True once the run has ended, one way or the other. */
  settled(): boolean;
  /** Resolves after `execution_success` and the final `executing: null`. */
  readonly done: Promise<RunEnd>;
}

const classOf = (graph: Record<string, unknown>, node: string): string | undefined => {
  const entry = graph[node];
  if (typeof entry !== 'object' || entry === null || !('class_type' in entry)) {
    return undefined;
  }
  return typeof entry.class_type === 'string' ? entry.class_type : undefined;
};

interface RunState {
  readonly promptId: string;
  readonly graph: Record<string, unknown>;
  readonly onProgress: (progress: EngineProgress) => void;
  readonly executed: Map<string, unknown>;
  cachedNodes: string[];
  /** The posted graph carries the skip node before its one sampler pass, so that pass can stop at a step boundary. */
  readonly skippable: boolean;
  skipped: SkipResult | undefined;
  started: boolean;
  succeeded: boolean;
  node: string | undefined;
  last: string;
  settle: { resolve(end: RunEnd): void; reject(error: AppError): void } | undefined;
}

const emit = (state: RunState, step?: { value: number; max: number }): void => {
  const nodeType = state.node === undefined ? undefined : classOf(state.graph, state.node);
  const progress: EngineProgress = {
    phase: nodeType?.includes(LOADER) === true ? 'loading' : 'running',
    ...(state.node === undefined ? {} : { node: state.node }),
    ...(nodeType === undefined ? {} : { nodeType }),
    ...(step === undefined ? {} : { step: step.value, steps: step.max }),
    ...(state.skippable ? { skippable: true } : {}),
  };
  const key = JSON.stringify(progress);
  if (key !== state.last) {
    state.last = key;
    state.onProgress(progress);
  }
};

const finish = (state: RunState, outcome: RunEnd | AppError): void => {
  const settle = state.settle;
  state.settle = undefined;
  if (outcome instanceof AppError) {
    settle?.reject(outcome);
  } else {
    settle?.resolve(outcome);
  }
};

/** `progress_state`: the step of the node that runs, when it counts more than one. */
const runningStep = (
  nodes: Extract<ComfyMessage, { type: 'progress_state' }>['data']['nodes'],
  node: string | undefined,
): { value: number; max: number } | undefined => {
  const entry = node === undefined ? undefined : nodes[node];
  return entry?.state === 'running' && entry.max > 1 ? entry : undefined;
};

const onExecuting = (state: RunState, node: string | null): void => {
  if (node !== null) {
    state.node = node;
    emit(state);
    return;
  }
  finish(
    state,
    state.succeeded
      ? {
          cachedNodes: state.cachedNodes,
          executed: state.executed,
          ...(state.skipped === undefined ? {} : { skipped: state.skipped }),
        }
      : new AppError('ENGINE_FAILED', 'the engine ended the job without a result', {
          details: { kind: 'other' },
        }),
  );
};

/** What a message only leaves in the run's state, as the end will read it. */
const record = (state: RunState, message: ComfyMessage): void => {
  switch (message.type) {
    case 'execution_start':
      state.started = true;
      return;
    case 'execution_cached':
      state.started = true;
      state.cachedNodes = message.data.nodes;
      return;
    case 'executed':
      state.executed.set(message.data.node, message.data.output);
      return;
    case 'execution_success':
      state.succeeded = true;
      return;
    case 'onart.skipped':
      state.skipped = { stepsDone: message.data.steps_done, stepsTotal: message.data.steps_total };
      return;
    default:
  }
};

const handle = (state: RunState, message: ComfyMessage): void => {
  if (message.data.prompt_id !== state.promptId) {
    return;
  }
  record(state, message);
  switch (message.type) {
    case 'executing':
      onExecuting(state, message.data.node);
      return;
    case 'progress':
      emit(state, message.data);
      return;
    case 'progress_state': {
      const step = runningStep(message.data.nodes, state.node);
      if (step !== undefined) {
        emit(state, step);
      }
      return;
    }
    case 'execution_interrupted':
      finish(state, new AppError('CANCELLED', 'the job was interrupted'));
      return;
    case 'execution_error':
      finish(state, executionFailure(message.data));
  }
};

/**
 * Builds the tracker of one prompt: maps ComfyUI's messages to `EngineProgress` — a loader
 * node is "loading", any other node "running", with steps from `progress` and
 * `progress_state` (duplicates dropped) — and settles on the end: success, an
 * `execution_error` (`ENGINE_FAILED` with `details.kind`) or an interrupt (`CANCELLED`).
 * Messages of other prompts are ignored. `skippable` (the graph got the skip node, `comfy-skip.ts`) marks every report of the run.
 */
export const makeRunTracker = (
  promptId: string,
  graph: Record<string, unknown>,
  onProgress: (progress: EngineProgress) => void,
  skippable: boolean,
): RunTracker => {
  const state: RunState = {
    promptId,
    graph,
    onProgress,
    executed: new Map(),
    cachedNodes: [],
    skippable,
    skipped: undefined,
    started: false,
    succeeded: false,
    node: undefined,
    last: '',
    settle: undefined,
  };
  const done = new Promise<RunEnd>((resolve, reject) => {
    state.settle = { resolve, reject };
  });
  // A run can fail before anyone awaits it (a cancel while the POST is out): not unhandled.
  void done.catch(() => undefined);
  return {
    handle: (message) => {
      handle(state, message);
    },
    fail: (error) => {
      finish(state, error);
    },
    started: () => state.started,
    settled: () => state.settle === undefined,
    done,
  };
};
