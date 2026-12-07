/**
 * A sandbox engine: one ComfyUI of an engine home, started on the CPU with its own data dir, model-paths yaml and (for the
 * importer's `validate`) zero-byte placeholder model files, stopped by the PID `launch.py` printed, and its folder deleted. It
 * loads no model and touches neither the studio, its data dir, Comfy Desktop nor the engine's own `extra_model_paths.yaml`. The
 * importer starts it on the repo's engine with the card hidden; the install's `node-list` step on the home it installs.
 */
import { spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';

import { AGENT_INSTANCE_PORTS, DEFAULT_SERVER_PORT, isReservedPort } from '@onart/contracts';

import {
  ENGINE_SECRET_ENV,
  ENGINE_SECRET_HEADER,
  newEngineSecret,
} from '../../comfy/engine-secret.ts';
import { renderModelPaths } from '../model-paths.ts';

import type { ProcessInfo } from '@onart/core';
import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

/**
 * Whether a port is one of the studio's, the Figma plugin's or the agents': the reserved range (contracts), and the
 * block from the studio's own port (9240) to the last agent instance (9289), which holds the engine, MCP, llama-server and slots.
 */
export const isForbiddenPort = (port: number): boolean =>
  isReservedPort(port) || (port >= DEFAULT_SERVER_PORT && port <= AGENT_INSTANCE_PORTS.to);

/** Asks the OS for a free loopback port. */
const listenOnce = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => {
        resolve(port);
      });
    });
  });

/**
 * A free loopback port outside the forbidden ranges: bind port 0 to learn one, repick while it falls in a range.
 * `listen` is the port source; tests pass a scripted one.
 */
export async function chooseFreePort(listen: () => Promise<number> = listenOnce): Promise<number> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const port = await listen();
    if (port > 0 && !isForbiddenPort(port)) {
      return port;
    }
  }
  throw new Error('no free port outside the reserved ranges after 50 tries');
}

/** The folders and files of one sandbox (all under `dir`, which is the importer's own folder in `.cache/tmp`). */
export interface SandboxLayout {
  readonly dir: string;
  readonly dataDir: string;
  readonly modelsDir: string;
  readonly tmpDir: string;
  readonly modelPaths: string;
}

/** The sandbox layout under `dir`. Pure. */
export const sandboxLayout = (dir: string): SandboxLayout => ({
  dir,
  dataDir: join(dir, 'data'),
  modelsDir: join(dir, 'models'),
  tmpDir: join(dir, 'tmp'),
  modelPaths: join(dir, 'model-paths.yaml'),
});

/** The engine's paths the sandbox starts from (an engine home). */
export interface EnginePaths {
  readonly python: string;
  readonly launch: string;
  readonly comfyDir: string;
  readonly customNodes: string;
}

/** The engine paths under an engine home. Pure. */
export const enginePaths = (home: string): EnginePaths => ({
  python: join(home, '.venv', 'Scripts', 'python.exe'),
  launch: join(home, 'launch.py'),
  comfyDir: join(home, 'ComfyUI'),
  customNodes: join(home, 'custom_nodes'),
});

/**
 * `launch.py`'s argument list for the sandbox: CPU only, its own data dir and yaml; `allowSystemDrive` for an installed
 * app's home, which may lie on the system drive and which `launch.py` refuses otherwise. Pure.
 */
export const launchArgs = (
  paths: EnginePaths,
  layout: SandboxLayout,
  port: number,
  allowSystemDrive = false,
): readonly string[] => [
  paths.launch,
  ...['--comfy-dir', paths.comfyDir, '--data-dir', layout.dataDir],
  ...['--model-paths', layout.modelPaths, '--port', String(port)],
  ...(allowSystemDrive ? ['--allow-system-drive'] : []),
  ...['--', '--cpu'],
];

/**
 * The child's environment on top of the parent's: no network for Hugging Face, temp inside the sandbox and, unless `hideGpu` is
 * false, no CUDA device.
 */
export function sandboxEnv(
  base: Readonly<Record<string, string | undefined>>,
  layout: SandboxLayout,
  hideGpu = true,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(base)) {
    if (value !== undefined) {
      env[name] = value;
    }
  }
  return {
    ...env,
    ...(hideGpu ? { CUDA_VISIBLE_DEVICES: '-1' } : {}),
    HF_HUB_OFFLINE: '1',
    TEMP: layout.tmpDir,
    TMP: layout.tmpDir,
  };
}

/**
 * The yaml of the sandbox's model root, rendered by infra's `renderModelPaths` (never by hand, x13) so the sandbox lists exactly the
 * folders the studio's engine does.
 */
export const sandboxModelPaths = (layout: SandboxLayout, customNodes: string): string =>
  renderModelPaths({ roots: [layout.modelsDir], extraLoraFolders: [], customNodes });

/**
 * Zero-byte placeholder files for `validate`: `files` are `<folder>/<name>` paths (folder first, forward slashes) under the model
 * root, so ComfyUI's combo lists contain the entry's file names and nothing is downloaded. Returns the paths written.
 */
export async function writePlaceholders(
  modelsDir: string,
  files: readonly string[],
): Promise<string[]> {
  const written: string[] = [];
  for (const file of files) {
    const target = join(modelsDir, ...file.split('/'));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, '');
    written.push(target);
  }
  return written;
}

/** What `launch.py` printed on its first line: the real interpreter PID and the port. */
interface LaunchLine {
  readonly pid: number;
  readonly port: number;
  readonly comfyui: string;
}

const parseLaunch = (line: string): LaunchLine | undefined => {
  try {
    const parsed = JSON.parse(line) as Partial<LaunchLine> & { event?: string };
    return parsed.event === 'launch' &&
      typeof parsed.pid === 'number' &&
      typeof parsed.port === 'number'
      ? { pid: parsed.pid, port: parsed.port, comfyui: String(parsed.comfyui) }
      : undefined;
  } catch {
    return undefined;
  }
};

type Child = ChildProcessByStdio<Writable, Readable, Readable>;

/** A running sandbox engine. */
export interface Sandbox {
  readonly layout: SandboxLayout;
  readonly port: number;
  /** The recorded interpreter PID and the launcher PID (the venv `python.exe`). */
  readonly pids: { readonly engine: number; readonly launcher: number };
  readonly comfyui: string;
  get(path: string): Promise<unknown>;
  /** `POST /prompt`: the HTTP status and the JSON answer. */
  prompt(graph: unknown): Promise<{ status: number; body: unknown }>;
  /** Stops the engine by its recorded PID, confirms it is gone and deletes the sandbox folder. */
  stop(): Promise<void>;
}

/** What starting a sandbox needs; tests may pass fakes for the process table. */
export interface SandboxOptions {
  /** The engine home to start (`launch.py`, the venv and the checkout in it). */
  readonly home: string;
  /** The sandbox folder: a fresh one under the importer's `.cache/tmp` folder, or the install's `<home>/cache/tmp`. */
  readonly dir: string;
  readonly info: ProcessInfo;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly log?: (line: string) => void;
  /** False leaves the card visible to the engine (it still runs `--cpu`): the choices a list offers are this PC's. Default true. */
  readonly hideGpu?: boolean;
  /** An abort ends the start, or a `get` of the running sandbox, at once: whatever started is stopped and the folder removed before the start rejects. */
  readonly signal?: AbortSignal;
  /** The home may lie on the system drive (an installed app's); see {@link launchArgs}. */
  readonly allowSystemDrive?: boolean;
  readonly launchTimeoutMs?: number;
  readonly readyTimeoutMs?: number;
  /** Zero-byte placeholder model files (`<folder>/<name>`, forward slashes) written before the engine starts (`validate`). */
  readonly placeholders?: readonly string[];
}

const waitLaunch = (child: Child, timeoutMs: number, signal?: AbortSignal): Promise<LaunchLine> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(signal.reason as Error);
    }
    const timer = setTimeout(() => {
      reject(new Error(`launch.py printed no launch line in ${String(timeoutMs)} ms`));
    }, timeoutMs);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason as Error);
      },
      { once: true },
    );
    let tail = '';
    child.stderr.on('data', (chunk: Buffer) => {
      tail = (tail + chunk.toString('utf8')).slice(-2000);
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      const launch = parseLaunch(line);
      if (launch !== undefined) {
        clearTimeout(timer);
        resolve(launch);
      }
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      reject(
        new Error(
          `launch.py exited with ${String(code)} before the launch line: ${tail.trim().split('\n').at(-1) ?? ''}`,
        ),
      );
    });
  });

/** The header every request to the sandbox engine carries: it answers only the secret it was started with. */
const authOf = (secret: string): Record<string, string> => ({ [ENGINE_SECRET_HEADER]: secret });

/** One poll of the server may take this long: an engine that accepts a request and never answers still meets the deadline. */
const POLL_LIMIT_MS = 5000;
/** A read of the running engine may take this long (`/object_info` builds every class's list: seconds, more under load). */
const READ_LIMIT_MS = 120_000;

/** A request's signal: its limit, and the caller's abort when there is one. */
const limited = (ms: number, signal?: AbortSignal): AbortSignal =>
  signal === undefined
    ? AbortSignal.timeout(ms)
    : AbortSignal.any([signal, AbortSignal.timeout(ms)]);

/**
 * Polls `GET /system_stats` until the server answers (the CPU start imports torch: tens of seconds). An engine that exits meanwhile
 * (a crash, a port taken since it was picked) will never answer, so the wait ends with it.
 */
async function waitReady(
  child: Child,
  server: { readonly port: number; readonly secret: string },
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<void> {
  const { port, secret } = server;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    signal?.throwIfAborted();
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(
        `the sandbox engine exited with ${String(child.exitCode ?? child.signalCode)} before it answered`,
      );
    }
    try {
      const response = await fetch(`http://127.0.0.1:${String(port)}/system_stats`, {
        headers: authOf(secret),
        signal: limited(POLL_LIMIT_MS, signal),
      });
      if (response.ok) {
        return;
      }
    } catch {
      // not listening yet, or no answer inside the poll's limit: the loop's checks decide
    }
    // an abort cuts the pause short: the loop's first check then throws its reason
    await sleep(1000, undefined, signal === undefined ? {} : { signal }).catch(() => undefined);
  }
  throw new Error(
    `the sandbox engine did not answer on port ${String(port)} in ${String(timeoutMs)} ms`,
  );
}

/** Waits for a child's close for at most `ms`; true when it closed. */
const closedWithin = (child: Child, ms: number): Promise<boolean> =>
  new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => {
      resolve(false);
    }, ms);
    child.once('close', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

/** Ends the engine we started: stdin closed first (launch.py's watchdog exits the engine), then a verified kill of the recorded PID. */
async function endEngine(
  child: Child,
  engine: { pid: number; facts: Awaited<ReturnType<ProcessInfo['describe']>> },
  info: ProcessInfo,
): Promise<void> {
  child.stdin.end();
  if (await closedWithin(child, 15_000)) {
    return;
  }
  if (engine.facts !== undefined && (await info.describe(engine.pid)) !== undefined) {
    await info.terminate(engine.facts); // re-checks start time and exe; never by name
  }
  child.kill(); // the launcher we spawned ourselves, by its own handle
  await closedWithin(child, 10_000);
}

/** Removes the sandbox folder, retrying while Windows still holds a handle. */
async function removeFolder(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true });
      return;
    } catch (error) {
      if (attempt === 9) {
        throw error;
      }
      await sleep(500);
    }
  }
}

/**
 * Starts the sandbox engine: writes the folders and the yaml, spawns `launch.py` on the CPU, waits for the launch line and for
 * the server. When the start fails halfway, whatever started is stopped and the folder removed before the error is thrown.
 */
export async function startSandbox(options: SandboxOptions): Promise<Sandbox> {
  const layout = sandboxLayout(options.dir);
  const paths = enginePaths(options.home);
  await mkdir(layout.tmpDir, { recursive: true });
  await mkdir(layout.dataDir, { recursive: true });
  await mkdir(layout.modelsDir, { recursive: true });
  await writeFile(layout.modelPaths, sandboxModelPaths(layout, paths.customNodes));
  await writePlaceholders(layout.modelsDir, options.placeholders ?? []);
  const port = await chooseFreePort();
  const secret = newEngineSecret();
  const args = launchArgs(paths, layout, port, options.allowSystemDrive);
  const child: Child = spawn(paths.python, [...args], {
    env: {
      ...sandboxEnv(options.env ?? process.env, layout, options.hideGpu ?? true),
      [ENGINE_SECRET_ENV]: secret,
    },
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child.stdin.on('error', () => undefined);
  // a launcher that cannot start (a venv that is not there) emits `error` and then closes, which `waitLaunch` reports
  child.on('error', () => undefined);
  const record = {
    pid: child.pid ?? 0,
    facts: undefined as Awaited<ReturnType<ProcessInfo['describe']>>,
  };
  try {
    const launch = await waitLaunch(child, options.launchTimeoutMs ?? 120_000, options.signal);
    record.pid = launch.pid;
    record.facts = await options.info.describe(launch.pid);
    options.log?.(
      `sandbox engine: launcher ${String(child.pid)}, interpreter ${String(launch.pid)}, port ${String(launch.port)}`,
    );
    const server = { port: launch.port, secret };
    await waitReady(child, server, options.readyTimeoutMs ?? 300_000, options.signal);
    return sandboxHandle({
      child,
      launch,
      layout,
      record,
      info: options.info,
      secret,
      signal: options.signal,
    });
  } catch (error) {
    await endEngine(child, record, options.info).catch(() => undefined);
    await removeFolder(layout.dir);
    throw error;
  }
}

function sandboxHandle(parts: {
  child: Child;
  launch: LaunchLine;
  layout: SandboxLayout;
  record: { pid: number; facts: Awaited<ReturnType<ProcessInfo['describe']>> };
  info: ProcessInfo;
  secret: string;
  signal: AbortSignal | undefined;
}): Sandbox {
  const { child, launch, layout, record, info, secret, signal } = parts;
  const base = `http://127.0.0.1:${String(launch.port)}`;
  let stopped = false;
  return {
    layout,
    port: launch.port,
    pids: { engine: launch.pid, launcher: child.pid ?? 0 },
    comfyui: launch.comfyui,
    get: async (path) => {
      const response = await fetch(`${base}${path}`, {
        headers: authOf(secret),
        signal: limited(READ_LIMIT_MS, signal),
      });
      if (!response.ok) {
        throw new Error(`GET ${path} answered ${String(response.status)}`);
      }
      return response.json();
    },
    prompt: async (graph) => {
      const response = await fetch(`${base}/prompt`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authOf(secret) },
        body: JSON.stringify({ prompt: graph, client_id: 'import-template' }),
      });
      return { status: response.status, body: await response.json() };
    },
    stop: async () => {
      if (stopped) {
        return;
      }
      stopped = true;
      await endEngine(child, record, info);
      await removeFolder(layout.dir);
    },
  };
}

interface EngineError {
  readonly message?: string;
  readonly details?: string;
}

interface PromptBody {
  readonly error?: EngineError | string;
  readonly node_errors?: Record<string, { errors?: EngineError[]; class_type?: string }>;
}

/** The top-level error of an answer as lines (none when there is none). */
function errorLines(error: PromptBody['error']): string[] {
  if (error === undefined) {
    return [];
  }
  if (typeof error === 'string') {
    return [error];
  }
  const details = error.details === undefined || error.details === '' ? '' : `: ${error.details}`;
  return [`${error.message ?? 'error'}${details}`];
}

/** The per-node errors of an answer as lines. */
function nodeErrorLines(nodeErrors: PromptBody['node_errors']): string[] {
  return Object.entries(nodeErrors ?? {}).flatMap(([id, node]) =>
    (node.errors ?? []).map((error) =>
      `${id} ${node.class_type ?? ''}: ${error.message ?? ''} ${error.details ?? ''}`.trim(),
    ),
  );
}

/**
 * The verdict of a `POST /prompt` answer: valid when the engine accepted the prompt (status 200) with no `node_errors`; otherwise
 * the engine's own messages, one per line. Execution after acceptance is ignored.
 */
export function promptVerdict(answer: { status: number; body: unknown }): string[] {
  const body = (answer.body ?? {}) as PromptBody;
  const lines = [...errorLines(body.error), ...nodeErrorLines(body.node_errors)];
  return answer.status !== 200 && lines.length === 0
    ? [`the engine answered ${String(answer.status)}`]
    : lines;
}
