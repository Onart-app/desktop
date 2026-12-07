// The engines module's fakes: fake engine processes, probes and engines, and in-memory engine records.

import { AppError } from '@onart/contracts';

import type { FakeProcessInfo } from '../../processes/testing/index.ts';
import type {
  Engine,
  EngineLaunch,
  EngineProbe,
  EngineProcess,
  EngineProcessHandle,
  EngineProgress,
  EngineRecord,
  EngineRecordStore,
  EngineResult,
  EngineTrace,
} from '../application/ports.ts';
import type { EngineIdentity } from '../domain/engine-identity.ts';
import type { ProcessFacts } from '../../processes/index.ts';
import type { EngineJob, EnginePostJob, JobId, SkipResult } from '@onart/contracts';

/** One engine the fake started: its handle and the levers a test pulls. */
interface FakeEngineRun {
  readonly handle: EngineProcessHandle;
  readonly port: number;
  stdinClosed: boolean;
  /** Ends the engine with `code`, as a crash or an exit would. */
  exit(code: number | null): void;
}

/** How the fake answers one `start`: launch (the default) or exit before the launch line. */
export type FakeStartScript = 'launch' | { readonly exit: number | null; readonly reason: string };

/** Options of `makeFakeEngineProcess`. */
interface FakeEngineProcessOptions {
  readonly info: FakeProcessInfo;
  readonly identity: EngineIdentity;
  /** Answers per start, in order; once used up, every start launches. */
  readonly script?: FakeStartScript[];
  /** What a launched run says it printed last. */
  readonly lastOutput?: string;
  /** The exit code after stdin closes; null = ignores stdin (forces the kill path). */
  readonly exitOnStdinClose?: number | null;
}

/** An `EngineProcess` fake whose engines register in the fake process table. */
export interface FakeEngineProcess extends EngineProcess {
  readonly runs: FakeEngineRun[];
}

/**
 * Builds a fake `EngineProcess`: each start adds a launcher (PID 1000 + 2n) and an
 * interpreter (PID 1001 + 2n) whose facts match `identity`, the interpreter listening on
 * the port. Closing stdin or a verified kill ends it.
 */
export const makeFakeEngineProcess = (options: FakeEngineProcessOptions): FakeEngineProcess => {
  const runs: FakeEngineRun[] = [];
  const script = [...(options.script ?? [])];
  const facts = (pid: number, parentPid: number, exe: string): ProcessFacts => ({
    pid,
    parentPid,
    exePath: `${options.identity.home}\\${exe}`,
    commandLine: `python.exe launch.py --data-dir ${options.identity.dataDir}`,
    startedAt: `2026-10-16T10:00:${String(runs.length).padStart(2, '0')}.000Z`,
  });
  const start = (port: number): ReturnType<EngineProcess['start']> => {
    const step = script.shift() ?? 'launch';
    if (step !== 'launch') {
      return Promise.resolve({ kind: 'exited', code: step.exit, reason: step.reason });
    }
    const launcherPid = 1000 + 2 * runs.length;
    const launch: EngineLaunch = {
      pid: launcherPid + 1,
      ppid: launcherPid,
      port,
      comfyui: '0.40.0',
      python: '3.12.13',
    };
    let resolveExit: (code: number | null) => void = () => undefined;
    const exited = new Promise<number | null>((resolve) => {
      resolveExit = resolve;
    });
    let done = false;
    const run: FakeEngineRun = {
      port,
      stdinClosed: false,
      exit: (code) => {
        if (done) {
          return;
        }
        done = true;
        options.info.remove(launch.pid);
        options.info.remove(launcherPid);
        resolveExit(code);
      },
      handle: {
        launcherPid,
        launch,
        exited,
        ...(options.lastOutput === undefined ? {} : { lastOutput: () => options.lastOutput ?? '' }),
        closeStdin: () => {
          run.stdinClosed = true;
          const code = options.exitOnStdinClose === undefined ? 15 : options.exitOnStdinClose;
          if (code !== null) {
            run.exit(code);
          }
        },
      },
    };
    options.info.add(facts(launcherPid, 1, '.venv\\Scripts\\python.exe'));
    options.info.add(facts(launch.pid, launcherPid, 'python\\python.exe'), port);
    for (const pid of [launcherPid, launch.pid]) {
      options.info.killHooks.set(pid, () => {
        run.exit(1);
      });
    }
    runs.push(run);
    return Promise.resolve({ kind: 'launched', handle: run.handle });
  };
  return { runs, start };
};

/**
 * An `EngineProbe` fake: ready when something listens on the port, after `failFirst`
 * unanswered polls; `never: true` keeps it silent forever (the ready timeout).
 */
export const makeFakeEngineProbe = (
  info: FakeProcessInfo,
  options: { failFirst?: number; never?: boolean } = {},
): EngineProbe & { polls: number } => {
  const probe = {
    polls: 0,
    ready: (port: number) => {
      probe.polls += 1;
      const answered = options.never !== true && probe.polls > (options.failFirst ?? 0);
      return Promise.resolve(answered && info.listeners.has(port));
    },
  };
  return probe;
};

/** An in-memory `EngineRecordStore`; `current` is what `engine.json` would hold. */
export const makeMemoryEngineRecords = (
  initial?: EngineRecord,
): EngineRecordStore & { current: EngineRecord | undefined } => {
  const store = {
    current: initial,
    read: () => Promise.resolve(store.current),
    write: (record: EngineRecord) => {
      store.current = record;
      return Promise.resolve();
    },
    clear: () => {
      store.current = undefined;
      return Promise.resolve();
    },
  };
  return store;
};

/** What a fake engine did, for assertions. */
interface FakeEngineCalls {
  ensureRunning: number;
  readonly runs: EngineJob[];
  /** The post-processing jobs it was asked to run, in order. */
  readonly posts: EnginePostJob[];
  freed: number;
  stopped: number;
  /** The jobs it was asked to forget, in order. */
  readonly forgotten: EngineTrace[];
  /** The jobs it was asked to skip, in order. */
  readonly skips: JobId[];
}

/** Options of `makeFakeEngine`. */
interface FakeEngineOptions {
  /** Writes the output file the run reports: tests put an image on their in-memory disk. */
  readonly writeOutput: (path: string, job: EngineJob) => void;
  /** Writes the output of a `postProcess`; without it `postProcess` fails with `INTERNAL`. */
  readonly writePostOutput?: (path: string, job: EnginePostJob) => void;
  /**
   * The picture a job marked `session` returns in memory (`EngineResult.picture`) instead of writing a file: without
   * it a session job fails with `INTERNAL`.
   */
  readonly picture?: (job: EngineJob | EnginePostJob) => Uint8Array;
  /** A failure to play instead of a result (any error), or `undefined` to succeed. */
  readonly fail?: () => Error | undefined;
  /** Holds every run until it settles (or the signal aborts it as `CANCELLED`). */
  readonly hold?: () => Promise<void> | undefined;
  /** Holds every `ensureRunning` until it settles: an engine start that takes its time (it ignores the caller's signal, as a real one). */
  readonly start?: () => Promise<void> | undefined;
  /** Progress to report before the result; default one `running` step. */
  readonly progress?: readonly EngineProgress[];
  /** What a remote engine reports of the call (`EngineResult.used`): the seed it drew with and its id for the call. */
  readonly used?: NonNullable<EngineResult['used']>;
  /**
   * How the engine answers `skip` (throw to refuse). Given, the engine has a `skip`: an answer ends that job's run with its
   * `stepsDone` in the result. Absent, the engine has none, as one that cannot stop a sampler.
   */
  readonly skip?: (jobId: JobId) => SkipResult;
}

/** An `Engine` fake with levers; `calls` records what the studio asked of it. */
export interface FakeEngine extends Engine {
  readonly calls: FakeEngineCalls;
}

/** A fake engine's record before anything was asked of it. */
const noCalls = (): FakeEngineCalls => ({
  ensureRunning: 0,
  runs: [],
  posts: [],
  freed: 0,
  stopped: 0,
  forgotten: [],
  skips: [],
});

/** What one run of a fake engine is given. */
interface FakeRun {
  readonly jobId: string;
  readonly signal: AbortSignal;
  readonly onProgress: (progress: EngineProgress) => void;
}

/** The shared play of one run: progress, hold, failure, then the result. */
const play = async (
  options: FakeEngineOptions,
  run: FakeRun,
  result: () => EngineResult,
): Promise<EngineResult> => {
  for (const step of options.progress ?? [{ phase: 'running', step: 1, steps: 1 }]) {
    run.onProgress(step);
  }
  const held = options.hold?.();
  if (held !== undefined) {
    await Promise.race([
      held,
      new Promise<never>((_resolve, reject) => {
        run.signal.addEventListener(
          'abort',
          () => {
            reject(new AppError('CANCELLED', 'the job was cancelled'));
          },
          { once: true },
        );
      }),
    ]);
  }
  const failure = options.fail?.();
  if (failure !== undefined) {
    throw failure;
  }
  return result();
};

/**
 * The result of a job: its picture in memory when it is marked `session` (the engine writes no file), else the file
 * `E:\engine\output\<jobId>_00001_.png` that `write` puts on the test's disk.
 */
const resultOf =
  (
    options: FakeEngineOptions,
    job: EngineJob | EnginePostJob,
    write: (path: string) => void,
    skipped: ReadonlyMap<string, SkipResult>,
  ): (() => EngineResult) =>
  () => {
    if (job.session === true) {
      if (options.picture === undefined) {
        throw new AppError('INTERNAL', 'the fake engine has no session picture');
      }
      return { outputs: [], picture: options.picture(job), cachedNodes: [], durationMs: 5 };
    }
    const path = `E:\\engine\\output\\${job.jobId}_00001_.png`;
    write(path);
    const stopped = skipped.get(job.jobId);
    return {
      outputs: [{ node: '1', path, folder: 'output' }],
      cachedNodes: [],
      durationMs: 5,
      ...(stopped === undefined ? {} : { skipped: stopped }),
      ...(options.used === undefined ? {} : { used: options.used }),
    };
  };

/**
 * Builds a fake `Engine` of kind `kind`: `run` reports the scripted progress, waits on `hold`,
 * fails as `fail` says, else writes `E:\engine\output\<jobId>_00001_.png` through
 * `writeOutput` and returns it as the one output; `postProcess` does the same through
 * `writePostOutput` and records the job in `calls.posts`. A job marked `session` gets `picture`'s bytes back in
 * `EngineResult.picture` and no file.
 */
export const makeFakeEngine = (kind: string, options: FakeEngineOptions): FakeEngine => {
  const calls = noCalls();
  /** The steps each honoured skip stopped its job at, of the steps its pass had. */
  const skipped = new Map<string, SkipResult>();
  /** The process is up: set by whatever starts the engine (a start, a run), cleared by `stop`; `state` reads it. */
  let up = false;
  return {
    kind,
    calls,
    ensureRunning: () => {
      calls.ensureRunning += 1;
      up = true;
      return options.start?.() ?? Promise.resolve();
    },
    run: (job, signal, onProgress) => {
      calls.runs.push(job);
      up = true;
      return play(
        options,
        { jobId: job.jobId, signal, onProgress },
        resultOf(
          options,
          job,
          (path) => {
            options.writeOutput(path, job);
          },
          skipped,
        ),
      );
    },
    postProcess: (job, signal, onProgress) => {
      calls.posts.push(job);
      up = true;
      const write = options.writePostOutput;
      if (write === undefined) {
        return Promise.reject(
          new AppError('INTERNAL', 'the fake engine has no postProcess output'),
        );
      }
      return play(
        options,
        { jobId: job.jobId, signal, onProgress },
        resultOf(
          options,
          job,
          (path) => {
            write(path, job);
          },
          skipped,
        ),
      );
    },
    ...(options.skip === undefined
      ? {}
      : {
          skip: (jobId: JobId) => {
            calls.skips.push(jobId);
            return Promise.try(() => {
              const answer = options.skip?.(jobId);
              if (answer !== undefined) {
                skipped.set(jobId, answer);
              }
              return answer ?? { stepsDone: 1, stepsTotal: 1 };
            });
          },
        }),
    free: () => {
      calls.freed += 1;
      return Promise.resolve();
    },
    stop: () => {
      calls.stopped += 1;
      up = false;
      return Promise.resolve();
    },
    state: () => ({ kind, state: up ? 'ready' : 'stopped', model: null }),
    forget: (trace) => {
      calls.forgotten.push(trace);
      return Promise.resolve();
    },
  };
};
