import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

import { AppError, HELD_LOADERS, sessionGraph, SKIP_REFUSAL } from '@onart/contracts';
import { HOLD_UNCONFIRMED_MS, skipRefusal } from '@onart/core';

import { collectOutputs } from './collect-outputs.ts';
import { cancelled, engineUnreachable, promptRejected } from './comfy-errors.ts';
import { cancelPrompt, makeRunWatchdog, QUEUE_ASK_MS, STALL_MS } from './comfy-cancel.ts';
import { comfyCall } from './comfy-http.ts';
import { forgetComfyJob, notePrompt } from './comfy-forget.ts';
import { historyOutputs, isPromptAccepted } from './comfy-messages.ts';
import { makeRunTracker } from './comfy-run.ts';
import { makeSkipNodeProbe, skipPrompt, spliceSkippable } from './comfy-skip.ts';
import { makeComfyHub } from './comfy-socket.ts';
import { makeHeldGraph, readMemory } from './held-graph.ts';
import { loadGraph, offloadGraph, releaseGraph } from './load-graph.ts';
import { buildPostProcessJob } from './postprocess-graphs.ts';
import { sessionOps, stashInputs, takePicture } from './session-memory.ts';
import { stageInputs } from './stage-inputs.ts';

import type { HeldGraph, PartSpec } from './held-graph.ts';
import type { PreviewMethod } from './preview-args.ts';
import type { JobPrompts } from './comfy-forget.ts';
import type { SilenceRules } from './comfy-cancel.ts';
import type { RunEnd, RunTracker } from './comfy-run.ts';
import type { NodeProbe } from './comfy-skip.ts';
import type { ComfyHub } from './comfy-socket.ts';
import type {
  ComfyGraph,
  EngineJob,
  EnginePostJob,
  LoaderTable,
  MemoryPartKey,
} from '@onart/contracts';
import type {
  Engine,
  EngineOutputFile,
  EnginePreview,
  EngineProgress,
  EngineResult,
  EngineSupervisor,
} from '@onart/core';

/** The slice of a pino logger the driver uses: raw engine payloads go only to `debug`. */
interface EngineLog {
  debug(fields: Record<string, unknown>, message: string): void;
}

/** What `makeComfyEngine` needs. */
interface ComfyEngineOptions {
  /** Starts and stops the process; `makeComfySupervisor` in the server, a stand-in in tests. */
  readonly supervisor: EngineSupervisor;
  /** `<data>\engine`: ComfyUI's `input\`, `output\` and `tmp\` (launch.py). */
  readonly engineDir: string;
  /** The client id of the first connection (default: random per engine). */
  readonly clientId?: string;
  /**
   * How long a running prompt may stay silent before it fails with `ENGINE_UNAVAILABLE`
   * (default 120 s; the first load of a big model is quiet for a while).
   */
  readonly watchdogMs?: number;
  /**
   * How long a prompt the engine still lists may stay silent before it is cancelled and fails `stalled` (default 10 min); each
   * silence of `watchdogMs` asks the engine first, and only an engine that does not list the prompt fails it `silent`.
   */
  readonly stallMs?: number;
  /** How long the ask of `GET /queue` waits for the engine's answer (default 5 s). */
  readonly queueAskMs?: number;
  /**
   * How the live preview of a generation is made, asked at every job (with the job, so the answer can follow its model) so a setting that
   * changes it takes effect on the next one; absent, the engine's own default (`COMFY_PREVIEW_ARGS`). A prompt with no preview listener
   * (a memory act, a post-processing job) never carries it.
   */
  readonly previewMethod?: (job: EngineJob) => PreviewMethod;
  readonly log?: EngineLog;
  /**
   * The engine's loaders (`loaderTableOf` over its node list): which loader classes hold a part and which run as the engine's
   * own. Absent, only our own nodes' rows (`HELD_LOADERS`): no ComfyUI loader is held.
   */
  readonly loaders?: LoaderTable;
}

/** The ComfyUI `Engine` plus an awaitable `close` of its WebSocket. */
export interface ComfyEngine extends Engine {
  /** Always there: this engine keeps pictures and inputs in memory for sessions (`Engine.forgetAll`). */
  forgetAll(): Promise<void>;
  /** Closes the shared WebSocket and resolves once it is closed; `run` reconnects later. */
  close(): Promise<void>;
}

interface Driver {
  readonly options: ComfyEngineOptions;
  readonly hub: ComfyHub;
  /** What a run's silence is judged by; `silenceMs` is the watchdog (a hold brings its own). */
  readonly silence: Pick<SilenceRules, 'silenceMs' | 'stallMs' | 'askMs'>;
  busy: boolean;
  /** The parts `parts(job)` named, by key: `hold` needs their literal inputs, which the port does not carry. */
  readonly known: Map<MemoryPartKey, PartSpec>;
  /** The graph rewrite over the engine's loader table. */
  readonly graphs: HeldGraph;
  /** The prompt ids of the recent jobs, for `forget` (bounded, `comfy-forget.ts`). */
  readonly prompts: JobPrompts;
  /** Whether the running engine has the pack's skip node. */
  readonly skipNode: NodeProbe;
}

/** The `job_…` label of a memory prompt (load, offload, release): it has no job, the label only names it in logs. */
const MEMORY_PROMPT_LABEL = 'job_0000000000';
const DEFAULT_WATCHDOG_MS = 120_000;
/** `CANCELLED` when the signal has aborted (a function, so the check is not narrowed away). */
const throwIfAborted = (signal: AbortSignal): void => {
  if (signal.aborted) {
    throw cancelled();
  }
};

const submit = async (driver: Driver, port: number, job: EngineJob, run: Run): Promise<void> => {
  const previewMethod =
    run.onPreview === undefined ? undefined : driver.options.previewMethod?.(job);
  const body = {
    prompt: job.payload,
    prompt_id: run.promptId,
    client_id: run.clientId,
    ...(previewMethod === undefined ? {} : { extra_data: { preview_method: previewMethod } }),
  };
  const answer = await comfyCall(port, 'POST', '/prompt', body);
  if (answer.status === 200 && isPromptAccepted(answer.body)) {
    return;
  }
  driver.options.log?.debug(
    { jobId: job.jobId, status: answer.status, body: answer.body },
    'prompt refused',
  );
  if (answer.status === 400) {
    throw promptRejected(answer.body);
  }
  throw new AppError('ENGINE_FAILED', `the engine answered ${String(answer.status)} to the job`, {
    details: { kind: 'other' },
  });
};

/** The files a finished prompt wrote: from `/history`, else from the `executed` messages. */
const finishedFiles = async (
  driver: Driver,
  port: number,
  promptId: string,
  executed: Map<string, unknown>,
): Promise<EngineOutputFile[]> => {
  const history = await comfyCall(port, 'GET', `/history/${promptId}`).catch(() => undefined);
  const outputs = historyOutputs(history?.body, promptId);
  return collectOutputs(
    outputs === undefined ? executed : Object.entries(outputs),
    driver.options.engineDir,
  );
};

/**
 * What a finished prompt gives the caller: the files it wrote (`finishedFiles`), or for a `session` job the picture its
 * `OnartSaveMemory` kept in the engine's memory (`/history` then holds the graph and is never read).
 */
const finishedResult = async (
  driver: Driver,
  port: number,
  job: EngineJob,
  done: { promptId: string; end: RunEnd; durationMs: number },
): Promise<EngineResult> => {
  const { promptId, end, durationMs } = done;
  const timing = {
    cachedNodes: end.cachedNodes,
    durationMs,
    ...(end.skipped === undefined ? {} : { skipped: end.skipped }),
  };
  if (job.session === true) {
    const picture = await takePicture(port, promptId);
    return { outputs: [], ...(picture === undefined ? {} : { picture }), ...timing };
  }
  return { outputs: await finishedFiles(driver, port, promptId, end.executed), ...timing };
};

/** What a caller hands one run: its abort signal and where progress and previews go (only a generation has previews). */
interface Hooks {
  readonly signal: AbortSignal;
  readonly onProgress: (progress: EngineProgress) => void;
  readonly onPreview: ((preview: EnginePreview) => void) | undefined;
  /**
   * The port of an engine already known to run (a memory prompt that unloads): the run then never calls `ensureRunning`,
   * so a stopped engine is not started by an unload. Absent, the run starts the engine as a job does.
   */
  readonly port?: number | undefined;
  /**
   * How long this prompt may stay silent before it fails; absent, the driver's `watchdogMs`. A `hold` reads a big file with no
   * word for minutes, so it takes the lane's own limit for a hold.
   */
  readonly silenceMs?: number | undefined;
}

interface Run extends Hooks {
  readonly promptId: string;
  readonly clientId: string;
  readonly tracker: RunTracker;
}

/**
 * One prompt on the shared socket: submit, follow, cancel on abort, collect the files. An
 * abort while the POST is out waits for its answer, then cancels the accepted prompt.
 */
const follow = async (
  driver: Driver,
  port: number,
  job: EngineJob,
  run: Run,
): Promise<EngineResult> => {
  const started = performance.now();
  const { promptId, tracker, signal } = run;
  const seen = { posted: false, abort: false };
  let cancelling: Promise<void> | undefined;
  const cancel = (): void => {
    cancelling ??= cancelPrompt(port, promptId, tracker);
  };
  const silenceMs = run.silenceMs ?? driver.silence.silenceMs;
  const watchdog = makeRunWatchdog({ ...driver.silence, silenceMs, port, promptId, tracker });
  const onAbort = (): void => {
    seen.abort = true;
    watchdog.stop();
    if (seen.posted) {
      cancel();
    }
  };
  signal.addEventListener('abort', onAbort, { once: true });
  const unsubscribe = driver.hub.subscribe(promptId, {
    onMessage: (message) => {
      if (message.type === 'execution_error') {
        driver.options.log?.debug({ jobId: job.jobId, payload: message.data }, 'execution_error');
      }
      watchdog.touch();
      tracker.handle(message);
    },
    onPreview: (preview) => {
      watchdog.touch();
      if (!tracker.settled()) {
        run.onPreview?.(preview);
      }
    },
    onDrop: (error) => {
      tracker.fail(error);
    },
  });
  try {
    if (signal.aborted) {
      throw cancelled();
    }
    try {
      await submit(driver, port, job, run);
    } catch (error) {
      if (seen.abort) {
        await cancelPrompt(port, promptId, tracker); // it may have been queued after all
        throw cancelled();
      }
      throw error;
    }
    seen.posted = true;
    if (seen.abort) {
      cancel();
    } else {
      watchdog.arm();
      if (!tracker.started()) {
        run.onProgress({ phase: 'queued' });
      }
    }
    const end = await tracker.done;
    return await finishedResult(driver, port, job, {
      promptId,
      end,
      durationMs: Math.round(performance.now() - started),
    });
  } finally {
    watchdog.stop();
    unsubscribe();
    signal.removeEventListener('abort', onAbort);
    await cancelling;
  }
};

/**
 * The graph with the skip node spliced in when it has one sampler pass that can stop and the running engine has the node
 * (asked once per engine start); `undefined` leaves the graph as it is. The node is spliced here, not by an adapter, so an
 * engine without our newer pack never gets a prompt naming a node it lacks.
 */
const withSkipNode = async (
  driver: Driver,
  port: number,
  graph: ComfyGraph,
): Promise<ComfyGraph | undefined> => {
  const spliced = spliceSkippable(graph);
  return spliced !== undefined && (await driver.skipNode.has(port)) ? spliced : undefined;
};

const runJob = async (driver: Driver, job: EngineJob, hooks: Hooks): Promise<EngineResult> => {
  const { signal, onProgress } = hooks;
  if (job.engine !== 'comfy') {
    throw new AppError('INTERNAL', `a "${job.engine}" job was sent to the ComfyUI engine`);
  }
  const port = hooks.port ?? (await driver.options.supervisor.ensureRunning()).port;
  throwIfAborted(signal); // before staging files or opening the socket
  if (job.session === true) {
    await stashInputs(port, job.inputs); // into the engine's memory, again on every run: a retry's earlier forget dropped them
  } else {
    await stageInputs(job.inputs, join(driver.options.engineDir, 'input'));
  }
  throwIfAborted(signal);
  const { clientId } = await driver.hub.open(port);
  const promptId = randomUUID();
  if (job.jobId !== MEMORY_PROMPT_LABEL) {
    notePrompt(driver.prompts, job.jobId, promptId); // a memory prompt has no job to forget
  }
  // progress names the classes the adapter wrote; the prompt posts the held graph (loaders are `OnartHeld*`)
  // a session job's graph saves and loads through the engine's memory; a post-process graph is that already (idempotent)
  const payload = job.session === true ? sessionGraph(job.payload as ComfyGraph) : job.payload;
  const skippable = await withSkipNode(driver, port, payload as ComfyGraph);
  const posted = skippable ?? payload;
  const tracker = makeRunTracker(promptId, posted, onProgress, skippable !== undefined);
  const held = { ...job, payload: driver.graphs.heldGraph(posted) };
  return follow(driver, port, held, { ...hooks, promptId, clientId, tracker });
};

/** One job on the shared socket, one at a time (the GPU lane): a second concurrent call is a `CONFLICT`. */
const exclusive = async (driver: Driver, job: EngineJob, hooks: Hooks): Promise<EngineResult> => {
  const { signal } = hooks;
  if (signal.aborted) {
    throw cancelled();
  }
  if (driver.busy) {
    throw new AppError('CONFLICT', 'the ComfyUI engine runs one job at a time');
  }
  driver.busy = true;
  try {
    return await runJob(driver, job, hooks);
  } finally {
    driver.busy = false;
  }
};

/**
 * A memory prompt on the lane: no outputs, nothing to cancel. `port` is given when the engine is known to run; `silenceMs`
 * replaces the job watchdog for a prompt that is quiet by nature (a hold).
 */
const runMemoryPrompt = (
  driver: Driver,
  payload: Record<string, unknown>,
  signal: AbortSignal,
  { port, silenceMs }: Pick<Hooks, 'port' | 'silenceMs'> = {},
): Promise<void> =>
  exclusive(
    driver,
    { jobId: MEMORY_PROMPT_LABEL, engine: 'comfy', payload, inputs: [] },
    { signal, onProgress: () => undefined, onPreview: undefined, port, silenceMs },
  ).then(() => undefined);

/** The port of the engine when it is ready, else undefined: a stopped engine holds nothing, so an unload never starts it. */
const readyPort = (supervisor: EngineSupervisor): number | undefined => {
  const { state, port } = supervisor.status();
  return state === 'ready' ? port : undefined;
};

/**
 * The model-memory methods of the engine, over the driver and the supervisor: a memory prompt runs
 * on the lane like a job, `release` posts `POST /onart/free` after its prompt, `memory()` reads the route.
 */
const memoryOps = (
  driver: Driver,
  supervisor: EngineSupervisor,
): Required<Pick<Engine, 'parts' | 'hold' | 'offload' | 'release' | 'memory'>> => ({
  parts: (job: EngineJob | EnginePostJob) => {
    // a post-processing job names the parts of its own graph (the upscaler, the cut-out), as a generation's graph does
    const payload =
      'payload' in job
        ? job.engine === 'comfy'
          ? job.payload
          : undefined
        : buildPostProcessJob(job).payload;
    if (payload === undefined) {
      return [];
    }
    const specs: PartSpec[] = driver.graphs.partsOf(payload);
    for (const spec of specs) {
      driver.known.set(spec.key, spec);
    }
    return specs;
  },
  hold: async (parts, place, signal, limitMs) => {
    for (const part of parts) {
      throwIfAborted(signal);
      const spec = driver.known.get(part.key);
      if (spec === undefined) {
        throw new AppError('INTERNAL', `the part ${part.key} was not named by parts()`);
      }
      await runMemoryPrompt(driver, loadGraph([spec], place), signal, {
        silenceMs: limitMs ?? HOLD_UNCONFIRMED_MS,
      });
    }
  },
  offload: async (keys) => {
    const port = readyPort(supervisor);
    if (keys.length > 0 && port !== undefined) {
      await runMemoryPrompt(driver, offloadGraph(keys), new AbortController().signal, { port });
    }
  },
  release: async (keys) => {
    const port = readyPort(supervisor);
    if (keys.length === 0 || port === undefined) {
      return;
    }
    await runMemoryPrompt(driver, releaseGraph(keys), new AbortController().signal, { port });
    const answer = await comfyCall(port, 'POST', '/onart/free');
    if (answer.status !== 200) {
      throw engineUnreachable(`POST /onart/free answered ${String(answer.status)}`);
    }
  },
  memory: () => readMemory(supervisor),
});

/**
 * The ComfyUI `Engine`: stages inputs into the engine's input
 * folder by sha256, keeps one `/ws` connection (one client id) shared by all jobs and routes
 * its messages by `prompt_id`, posts the graph with our own `prompt_id`, maps messages to
 * progress, cancels with `/queue` delete + `/interrupt {prompt_id}` (an abort during the POST
 * waits for its answer first, then waits for `execution_interrupted` or for the prompt to
 * leave `GET /queue`), asks `GET /queue` when a prompt stays silent for `watchdogMs` (a hold, which reads a file with no word, for
 * `HOLD_UNCONFIRMED_MS`): a prompt still listed keeps its run waiting up to `stallMs` (then `ENGINE_FAILED` kind `stalled`), one
 * not listed or an engine that does not answer fails `ENGINE_UNAVAILABLE` kind `silent`, releases with `POST /onart/free`, returns the files the job wrote (from `/history`, else the
 * `executed` messages), and hands the live previews that name its prompt (binary type-4 frames, routed by the
 * hub) to `run`'s `onPreview`. One job at a time (the GPU lane): a second concurrent `run` is a
 * `CONFLICT`. `postProcess` turns a procedure into its graph
 * (`postprocess-graphs.ts`) and runs it the same way. A dropped socket fails the running job (`ENGINE_UNAVAILABLE`); the next `run`
 * reconnects. Errors: `ENGINE_UNAVAILABLE`, `ENGINE_FAILED` (`details.kind`, `not-loaded` when a held part is gone), `CANCELLED`.

 * The model memory:`parts(job)` names a job's model parts (`partsOf`) and remembers their loader
 * inputs; a job's graph is posted with each loader rewritten to its `OnartHeld*` lookup (`heldGraph`), so a part is
 * read from disk only by `hold` (`OnartLoad`). `offload` and `release` run their prompts on the lane; `release` then
 * posts `POST /onart/free` (ours), never ComfyUI's `/free`, which would push every other held part out. `memory()` reads
 * `GET /onart/memory`. `free()` releases every held part. `forget(trace)` deletes a job's `/history` entries
 * and the files it left in the engine folders. `skip(jobId)` posts `/onart/skip` for the job's latest prompt; the engine's
 * `onart.skipped` message gives the result its `stepsDone`, and the run goes on to the save.
 */
export const makeComfyEngine = (options: ComfyEngineOptions): ComfyEngine => {
  const driver: Driver = {
    options,
    hub: makeComfyHub(options.clientId === undefined ? {} : { clientId: options.clientId }),
    silence: {
      silenceMs: options.watchdogMs ?? DEFAULT_WATCHDOG_MS,
      stallMs: options.stallMs ?? STALL_MS,
      askMs: options.queueAskMs ?? QUEUE_ASK_MS,
    },
    busy: false,
    known: new Map(),
    graphs: makeHeldGraph(options.loaders ?? HELD_LOADERS),
    prompts: new Map(),
    skipNode: makeSkipNodeProbe(),
  };
  const { supervisor } = options;
  const memory = memoryOps(driver, supervisor);
  return {
    kind: 'comfy',
    ensureRunning: async () => {
      await supervisor.ensureRunning();
    },
    run: (job, signal, onProgress, onPreview) =>
      exclusive(driver, job, { signal, onProgress, onPreview }),
    postProcess: (job, signal, onProgress) =>
      exclusive(driver, buildPostProcessJob(job, job.session === true), {
        signal,
        onProgress,
        onPreview: undefined,
      }),
    ...memory,
    skip: (jobId) => {
      const port = readyPort(supervisor);
      const promptId = driver.prompts.get(jobId)?.at(-1);
      if (port === undefined || promptId === undefined) {
        return Promise.reject(skipRefusal(SKIP_REFUSAL.notRunning));
      }
      return skipPrompt(port, promptId);
    },
    ownFiles: (job) => (job.engine === 'comfy' ? driver.graphs.ownFiles(job.payload) : []),
    free: async () => {
      const { state, port } = supervisor.status();
      if (state !== 'ready' || port === undefined) {
        return; // nothing loaded: no engine
      }
      const { held } = await memory.memory();
      await memory.release(held.map((part) => part.key));
    },
    forget: (trace) =>
      forgetComfyJob(driver.prompts, options.engineDir, readyPort(supervisor), trace),
    ...sessionOps(supervisor),
    close: () => driver.hub.close(),
    stop: async () => {
      await driver.hub.close();
      await supervisor.stop();
    },
    state: () => supervisor.status(),
  };
};
