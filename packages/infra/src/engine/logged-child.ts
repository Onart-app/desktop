import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, renameSync, writeSync } from 'node:fs';
import { appendFile, copyFile, mkdir, open, rename, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { ProcessFacts, ProcessInfo } from '@onart/core';
import type { ChildProcess } from 'node:child_process';
import type { Socket } from 'node:net';
import type { Writable } from 'node:stream';

// Spawning a child whose output goes to a log and whose facts are recorded at once (llama-server, the MCP server): the shared
// steps of both launchers. What differs is the child's manners (`mode`) and its start line; the record is the caller's.

/** What a launcher over {@link spawnLogged} takes. */
export interface LoggedLauncherOptions {
  /** The process table (`makeWindowsProcessInfo()`): the launcher asks it for the new process's facts. */
  readonly info: Pick<ProcessInfo, 'describe'>;
  /** A log file larger than this is rotated before a run starts; 10 MiB. */
  readonly rotateBytes?: number;
  /** Epoch ms for the start line and the stand-in facts; `Date.now`. */
  readonly now?: () => number;
  /** How often a running child's log is looked at for its size bound; 30 s. */
  readonly rotateCheckMs?: number;
}

/** How often a running child's log is looked at when the launcher gives no other period. */
const ROTATE_CHECK_MS = 30_000;

/** The size above which a log is rotated before a run starts: 10 MiB (the engine's and the studio server's console logs too). */
export const LOG_ROTATE_BYTES = 10 * 1024 * 1024;

/** `llm.log` → `llm.1.log`: the single older generation. */
const rotatedName = (file: string): string =>
  file.endsWith('.log') ? `${file.slice(0, -'.log'.length)}.1.log` : `${file}.1`;

/** The log's size, `0` when it does not exist. */
const sizeOf = async (file: string): Promise<number> =>
  (await stat(file).catch(() => undefined))?.size ?? 0;

/**
 * Moves a log over the limit to its older generation (replacing the one there), so the next run appends to a new
 * file. Returns the size the new run starts at. Best effort: a log another program holds without share-delete cannot
 * be renamed, and the run then appends to it (its size is the start), so a start never fails over a log.
 */
export const rotateIfLarge = async (
  file: string,
  limit: number = LOG_ROTATE_BYTES,
): Promise<number> => {
  const size = await sizeOf(file);
  if (size <= limit) {
    return size;
  }
  try {
    await rename(file, rotatedName(file));
  } catch {
    return size; // held by another program: keep appending
  }
  return 0;
};

/** A log the studio writes chunk by chunk: it rotates the moment it passes its bound, so a run of days stays bounded. */
export interface RotatingLog {
  /** False when the log could not be opened: its chunks are dropped, as a full drive's are. */
  readonly writable: boolean;
  write(data: string | Buffer): void;
  end(): void;
}

/**
 * Opens `file` for appending, `startSize` bytes already in it. A write that takes it past `limit` moves it to
 * `<name>.1.log` (the single older generation, replaced) and goes on in a new file: the chunk that crossed the bound is
 * in the older one, so no line is lost. Best effort like {@link rotateIfLarge}: a log another program holds cannot be moved,
 * and is appended to until it passes the bound again.
 */
export const openRotatingLog = (file: string, limit: number, startSize: number): RotatingLog => {
  mkdirSync(dirname(file), { recursive: true });
  let fd: number | undefined;
  let size = startSize;
  const reopen = (): void => {
    try {
      fd = openSync(file, 'a');
    } catch {
      fd = undefined; // an unopenable log loses its lines and nothing else
    }
  };
  const rotate = (): void => {
    size = 0; // moved or not, the next look is a whole bound away
    try {
      renameSync(file, rotatedName(file));
    } catch {
      return; // held by another program: keep appending
    }
    const older = fd;
    reopen();
    if (older !== undefined) {
      closeSync(older);
    }
  };
  reopen();
  return {
    get writable() {
      return fd !== undefined;
    },
    write: (data) => {
      if (fd === undefined) {
        return;
      }
      try {
        size += typeof data === 'string' ? writeSync(fd, data) : writeSync(fd, data);
      } catch {
        return; // a full drive: the line is dropped
      }
      if (size > limit) {
        rotate();
      }
    },
    end: () => {
      if (fd !== undefined) {
        closeSync(fd);
        fd = undefined;
      }
    },
  };
};

/**
 * Moves what a running child has written to its log, when that is over `limit`, to `<name>.1.log` and empties the log, which
 * the child goes on appending to through the descriptor it holds (a rename would leave it writing into the older file). The
 * bytes written while the copy ran are added to the older file before the log is emptied. Returns whether it rotated; a
 * log it cannot copy is left whole for the next look. Only the instant between the last size read and the empty can take a
 * byte of the child's own.
 */
export const rotateRunningLog = async (
  file: string,
  limit: number = LOG_ROTATE_BYTES,
): Promise<boolean> => {
  if (rotating.has(file)) {
    return false; // another look at this log is under way (two watchers must not copy over each other)
  }
  rotating.add(file);
  try {
    return await moveRunningLog(file, limit);
  } finally {
    rotating.delete(file);
  }
};

/** The logs a rotation is moving now. */
const rotating = new Set<string>();

const moveRunningLog = async (file: string, limit: number): Promise<boolean> => {
  if ((await sizeOf(file)) <= limit) {
    return false;
  }
  const older = rotatedName(file);
  try {
    await copyFile(file, older);
  } catch {
    return false; // the older generation is held or the log is gone: nothing was emptied
  }
  const handle = await open(file, 'r+').catch(() => undefined);
  if (handle === undefined) {
    return false;
  }
  try {
    const copied = (await stat(older)).size;
    const { size } = await handle.stat();
    if (size > copied) {
      const tail = Buffer.alloc(size - copied);
      await handle.read(tail, 0, tail.length, copied);
      await appendFile(older, tail);
    }
    await handle.truncate(0);
    return true;
  } finally {
    await handle.close();
  }
};

/**
 * Looks at a log a process holds open every period and rotates it past the bound ({@link rotateRunningLog}), until `ended`
 * answers true (asked before each look). The look never holds the studio open and never throws.
 */
export const watchRunningLog = (
  options: Pick<LoggedLauncherOptions, 'rotateBytes' | 'rotateCheckMs'>,
  logFile: string,
  ended: () => Promise<boolean> | boolean,
): void => {
  const limit = options.rotateBytes ?? LOG_ROTATE_BYTES;
  const look = async (): Promise<void> => {
    if (await ended()) {
      clearInterval(watch);
      return;
    }
    await rotateRunningLog(logFile, limit);
  };
  const watch = setInterval(() => {
    look().catch(() => undefined); // a failed look is made again at the next
  }, options.rotateCheckMs ?? ROTATE_CHECK_MS);
  watch.unref();
};

/** Looks at a running child's log every period and rotates it past the bound, until the child has exited. */
const watchLogSize = (
  options: LoggedLauncherOptions,
  logFile: string,
  exited: Promise<unknown>,
): void => {
  let gone = false;
  void exited.then(() => {
    gone = true;
  });
  watchRunningLog(options, logFile, () => gone);
};

/**
 * Watches the log of a process the studio did not spawn but still holds (`pid`, a server a crashed studio left that could not
 * be ended): the same watch a spawn gets, until the process table no longer knows the process.
 */
export const watchAdoptedLog = (
  options: LoggedLauncherOptions,
  logFile: string,
  pid: number,
): void => {
  watchRunningLog(
    options,
    logFile,
    // a table that fails says nothing about the process: it is taken as still there
    async () => (await options.info.describe(pid).catch(() => null)) === undefined,
  );
};

/** What to spawn, how the child lives, and what its log's first line says. */
export interface LoggedSpawn {
  readonly exe: string;
  readonly args: readonly string[];
  /** Stdout and stderr are appended to this file through one file descriptor. */
  readonly logFile: string;
  /**
   * `detached`: llama-server outlives the studio (no stdin, own console); `leashed`: the MCP server's stdin is a pipe the
   * studio holds and only closes, so a studio that dies hard takes the child along.
   */
  readonly mode: 'detached' | 'leashed';
  /** Variables set on top of the studio's own. */
  readonly env?: Readonly<Record<string, string>> | undefined;
  /** What follows the timestamp in the log's first line. */
  readonly startLine: string;
}

/** A child that exists, with the facts the record keeps. */
export interface LoggedChild {
  readonly pid: number;
  /** Settles with the exit code (`null`: a signal, a kill or an error); never rejects. */
  readonly exited: Promise<{ code: number | null }>;
  /** The process as the table describes it right after the spawn (stand-in facts when it is already gone). */
  readonly facts: ProcessFacts;
  /** The log's size before this run wrote to it. */
  readonly logOffset: number;
  /** The leash of a `leashed` child; `null` when detached. */
  readonly stdin: Writable | null;
}

/** Waits until the child exists (`spawn`) or cannot be made (`error`, e.g. a missing exe). */
const spawned = (child: ChildProcess, exe: string): Promise<void> =>
  new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    // stays after a successful spawn, so a later 'error' (a failed kill) is handled and not thrown
    child.once('error', (error) => {
      reject(new Error(`Cannot start ${exe}: ${error.message}`, { cause: error }));
    });
  });

/** A never-rejecting promise of the child's exit. */
const exitOf = (child: ChildProcess): Promise<{ code: number | null }> =>
  new Promise((done) => {
    child.once('exit', (code) => {
      done({ code });
    });
    child.once('error', () => {
      done({ code: null });
    });
  });

/** What the stand-in facts of a process that ended before it could be described say. */
const standInFacts = (spec: LoggedSpawn, pid: number, now: number): ProcessFacts => ({
  pid,
  parentPid: process.pid,
  exePath: spec.exe,
  commandLine: [spec.exe, ...spec.args].join(' '),
  startedAt: new Date(now).toISOString(),
});

/**
 * Spawns the child hidden with its output appended straight to the log (one file descriptor, so a detached child keeps
 * writing if the studio dies, and the log's byte count is exact); a log over the limit is first moved to `<name>.1.log`. It
 * resolves when the process exists, not when it is ready. `facts` come from the process table right after the spawn;
 * a process already gone gets stand-in facts and its `exited` settles at once.

 * @throws {Error} when the program cannot be spawned, or the process table fails (the child is then ended by its own handle).
 */
export const spawnLogged = async (
  options: LoggedLauncherOptions,
  spec: LoggedSpawn,
): Promise<LoggedChild> => {
  const now = options.now ?? Date.now;
  await mkdir(dirname(spec.logFile), { recursive: true });
  const logOffset = await rotateIfLarge(spec.logFile, options.rotateBytes ?? LOG_ROTATE_BYTES);
  const fd = openSync(spec.logFile, 'a');
  let child: ChildProcess;
  try {
    writeSync(fd, `--- ${new Date(now()).toISOString()} start ${spec.startLine}\n`);
    child = spawn(spec.exe, [...spec.args], {
      windowsHide: true,
      stdio: [spec.mode === 'leashed' ? 'pipe' : 'ignore', fd, fd],
      ...(spec.mode === 'detached' ? { detached: true } : {}),
      ...(spec.env === undefined ? {} : { env: { ...process.env, ...spec.env } }),
    });
  } finally {
    closeSync(fd); // the child holds its own copy
  }
  await spawned(child, spec.exe);
  const pid = child.pid ?? 0;
  const exited = exitOf(child);
  watchLogSize(options, spec.logFile, exited);
  // a pipe whose reader is gone raises EPIPE on close: the child is leaving anyway
  child.stdin?.on('error', () => undefined);
  child.unref();
  (child.stdin as unknown as Socket | null)?.unref(); // a pipe is a socket: it must not hold the studio open
  try {
    const facts = (await options.info.describe(pid)) ?? standInFacts(spec, pid, now());
    return { pid, exited, facts, logOffset, stdin: child.stdin };
  } catch (error) {
    child.kill(); // the process we spawned ourselves, by its own handle; no record exists for it
    throw error;
  }
};
