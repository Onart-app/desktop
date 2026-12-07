import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import { reapOwnEngine } from '@onart/core';
import { z } from 'zod';

import {
  ENGINE_SECRET_ENV,
  holdEngineSecret,
  newEngineSecret,
  releaseEngineSecret,
} from '../comfy/engine-secret.ts';
import { LOG_ROTATE_BYTES, openRotatingLog, rotateIfLarge } from './logged-child.ts';

import type { EngineInstall } from './engine-install.ts';
import type {
  EngineIdentity,
  EngineLaunch,
  EngineProcess,
  EngineStartResult,
  ProcessInfo,
} from '@onart/core';
import type { ChildProcessByStdio } from 'node:child_process';
import type { RotatingLog } from './logged-child.ts';
import type { Readable, Writable } from 'node:stream';

/** The first stdout line of the engine's launcher, `engines/comfy/launch.py`. */
const LaunchLineSchema = z.object({
  event: z.literal('launch'),
  pid: z.int().positive(),
  ppid: z.int().nonnegative(),
  port: z.int().positive(),
  comfyui: z.string(),
  python: z.string(),
});

/** Parses the launch line; undefined for any other line. */
export const parseLaunchLine = (line: string): EngineLaunch | undefined => {
  try {
    const parsed = LaunchLineSchema.safeParse(JSON.parse(line));
    if (!parsed.success) {
      return undefined;
    }
    const { pid, ppid, port, comfyui, python } = parsed.data;
    return { pid, ppid, port, comfyui, python };
  } catch {
    return undefined;
  }
};

/** Takes one chunk of the engine's output somewhere other than `engine.log`; it never throws. */
export type EngineOutputWriter = (data: string | Buffer) => void;

/** What the launcher needs: the install, our data dir, the log file, extra ComfyUI flags. */
export interface EngineLauncherOptions {
  readonly install: Pick<EngineInstall, 'python' | 'launch' | 'comfyDir' | 'modelPaths'>;
  readonly dataDir: string;
  /** `data/logs/engine.log`: every stdout line after the first and all of stderr. */
  readonly logFile: string;
  /**
   * The writer the output goes to instead of `logFile` while it gives one (the anonymous session's `engine.log`
   * while a job of the session holds the lane); asked for each chunk. Absent: everything goes to `logFile`.
   */
  readonly route?: () => EngineOutputWriter | undefined;
  /**
   * ComfyUI flags after `--`, e.g. `['--cpu']`; launch.py refuses managed ones (exit 2). A function is asked at every spawn, so a
   * flag changed since the last start reaches the next one.
   */
  readonly extraArgs?: readonly string[] | (() => readonly string[]);
  /** True for an installed app: `launch.py` then lets the engine's folders lie on the system drive. */
  readonly allowSystemDrive?: boolean;
  /** The process table: on a launch timeout it finds and ends our engine tree. */
  readonly info: ProcessInfo;
  /** Who our engine is (home and data dir): only such processes are ended. */
  readonly identity: EngineIdentity;
  /** How long to wait for the launch line before ending the launcher (default 60 s). */
  readonly launchTimeoutMs?: number;
  /** The size at which `engine.log` rotates, at a start and while the engine runs; 10 MiB. */
  readonly rotateBytes?: number;
  /**
   * Runs before every spawn, e.g. writing `extra_model_paths.yaml` from the config. When it
   * throws, nothing starts and the start resolves as exited with the error as the reason.
   */
  readonly prepare?: () => Promise<void>;
}

type EngineChild = ChildProcessByStdio<Writable, Readable, Readable>;

const STDERR_TAIL = 4096;

/** The last line `launch.py` or Python printed: why it refused or crashed. */
const lastLine = (tail: string): string =>
  tail
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .at(-1) ?? 'no output';

const argsFor = (options: EngineLauncherOptions, port: number): string[] => {
  const { install, dataDir, allowSystemDrive = false } = options;
  const extraArgs =
    typeof options.extraArgs === 'function' ? options.extraArgs() : (options.extraArgs ?? []);
  return [
    install.launch,
    ...['--comfy-dir', install.comfyDir, '--data-dir', dataDir],
    ...['--model-paths', install.modelPaths, '--port', String(port)],
    ...(allowSystemDrive ? ['--allow-system-drive'] : []),
    ...(extraArgs.length > 0 ? ['--', ...extraArgs] : []),
  ];
};

/** Ends what a launcher that never reported a launch line left running: our own tree only. */
const reapTimedOut = async (child: EngineChild, options: EngineLauncherOptions): Promise<void> => {
  try {
    const root = child.pid === undefined ? undefined : await options.info.describe(child.pid);
    if (root !== undefined) {
      await reapOwnEngine(
        {
          info: options.info,
          identity: options.identity,
          sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
        },
        root,
      );
    }
  } catch {
    // PowerShell failed: the direct kill below still ends the launcher we spawned
  }
  child.kill(); // the launcher we spawned ourselves, by its own handle
};

/** Follows one child: its launch line, its log, its exit. */
const follow = (
  child: EngineChild,
  log: RotatingLog,
  options: EngineLauncherOptions,
): Promise<EngineStartResult> =>
  new Promise((resolve) => {
    const timeoutMs = options.launchTimeoutMs ?? 60_000;
    let tail = '';
    let launch: EngineLaunch | undefined;
    let logOpen = true;
    const closeLog = (): void => {
      if (logOpen) {
        logOpen = false;
        log.end();
      }
    };
    const write = (data: string | Buffer): void => {
      const routed = options.route?.();
      if (routed !== undefined) {
        routed(data); // the writer owns where it goes, and drops what it cannot write: never `logFile`
      } else if (logOpen && log.writable) {
        log.write(data);
      }
    };
    // 'close', not 'exit': it comes after the last output, so the log is complete.
    const exited = new Promise<number | null>((done) => {
      child.once('close', (code) => {
        done(code);
      });
      child.once('error', () => {
        done(null);
      });
    });
    const timer = setTimeout(() => {
      tail += `\nno launch line within ${String(timeoutMs)} ms`;
      child.stdin.end(); // the engine's watchdog ends it when it runs at all
      // Resolve from here, not from 'close': a grandchild that holds the pipes open would
      // keep 'close' away.
      void reapTimedOut(child, options).then(() => {
        closeLog();
        resolve({ kind: 'exited', code: null, reason: lastLine(tail) });
      });
    }, timeoutMs);
    child.stderr.on('data', (chunk: Buffer) => {
      write(chunk);
      tail = (tail + chunk.toString('utf8')).slice(-STDERR_TAIL);
    });
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', (line) => {
      const first = launch === undefined ? parseLaunchLine(line) : undefined;
      if (first === undefined) {
        write(`${line}\n`);
        return;
      }
      launch = first;
      clearTimeout(timer);
      const stdin = child.stdin;
      resolve({
        kind: 'launched',
        handle: {
          launcherPid: child.pid ?? 0,
          launch,
          exited,
          closeStdin: () => stdin.end(),
          lastOutput: () => lastLine(tail),
        },
      });
    });
    child.once('error', (error) => {
      tail += `\n${error.message}`;
    });
    void exited.then((code) => {
      clearTimeout(timer);
      closeLog();
      resolve({ kind: 'exited', code, reason: lastLine(tail) }); // no-op once launched or timed out
    });
  });

/**
 * The real `EngineProcess`: the venv python runs `launch.py` hidden, with
 * stdin piped and held open — the watchdog ends the engine when it closes, also when this
 * process dies — and stdout/stderr appended to `engine.log`. Resolves on the launch line
 * (the real interpreter PID) or on an exit before it (2 = refused). When no launch line
 * comes within `launchTimeoutMs`, it ends stdin, reaps our own verified engine tree (the
 * venv launcher and the interpreter below it) and resolves as exited from the timer.
 */
export const makeEngineLauncher = (options: EngineLauncherOptions): EngineProcess => ({
  start: async (port) => {
    try {
      await options.prepare?.();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { kind: 'exited', code: null, reason: `prepare failed: ${reason}` };
    }
    const limit = options.rotateBytes ?? LOG_ROTATE_BYTES;
    // a run starts a new engine.log when the last grew past the bound, and the run itself rotates it at the bound
    const log = openRotatingLog(
      options.logFile,
      limit,
      await rotateIfLarge(options.logFile, limit),
    );
    log.write(`--- ${new Date().toISOString()} start on port ${String(port)}\n`);
    // The engine answers only requests that carry this start's secret: held by its port for the client and the probe,
    // handed to the child in the environment (a command line is readable by every process of the account), ended with it
    const secret = newEngineSecret();
    holdEngineSecret(port, secret);
    const child = spawn(options.install.python, argsFor(options, port), {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      // Python block-buffers a pipe: a line a node `print`s would arrive under a later job, and `route` judges a line by when it
      // comes, so a session job's text would land in `engine.log`. UTF-8: in the PC's code page a character outside it in an error
      // text (a file's name) raises inside logging's own handler, which ends the engine's queue worker for good
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        PYTHONIOENCODING: 'utf-8',
        [ENGINE_SECRET_ENV]: secret,
      },
    });
    child.once('close', () => {
      releaseEngineSecret(port, secret);
    });
    child.stdin.on('error', () => undefined); // the engine may close its end first: not ours to report
    return follow(child, log, options);
  },
});
