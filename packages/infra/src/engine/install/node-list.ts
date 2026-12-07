import { readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import { writeAtomic } from '../../files/atomic-file.ts';
import { makeWindowsProcessInfo } from '../windows-processes.ts';
import { startSandbox } from './node-sandbox.ts';
import { reduceObjectInfo } from './object-info.ts';
import { readInstallRecord, recordHas } from './record.ts';

import type { ObjectInfoFixture } from '@onart/contracts';
import type { RawObjectInfo } from './object-info.ts';

/** The node list of an engine home, next to its `install.json`. */
export const NODE_LIST_FILE = 'node-list.json';

/** What a capture hands back: the ComfyUI version that answered and its `/object_info`. */
export interface NodeListCapture {
  readonly comfyui: string;
  readonly objectInfo: RawObjectInfo;
}

/** What {@link CaptureNodeList} is asked for. */
export interface NodeListRequest {
  /** The engine home to start. */
  readonly home: string;
  /** A folder of its own for the sandbox to live in; the capture deletes it. */
  readonly dir: string;
  /** The environment the engine inherits (the install's: caches and temp stay off C:). */
  readonly env: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  /** The home may lie on the system drive: this install keeps no guard of it (an installed app). */
  readonly allowSystemDrive: boolean;
  readonly log: (line: string) => void;
}

/**
 * Starts the engine of a home once, asks it for `/object_info` and ends it, every process it started gone and its folder
 * deleted. The install takes the real one ({@link captureInSandbox}); a test hands a fake.
 */
export type CaptureNodeList = (request: NodeListRequest) => Promise<NodeListCapture>;

/**
 * The real capture: a sandbox engine of the home on the CPU (`--cpu`, its own data dir, empty model folders, our `custom_nodes`
 * named so a pack counts) with the card left visible, because some inputs list their choices by what the card can do. Loads no model.
 */
export const captureInSandbox: CaptureNodeList = async (request) => {
  const sandbox = await startSandbox({
    home: request.home,
    dir: request.dir,
    info: makeWindowsProcessInfo(),
    env: request.env,
    hideGpu: false,
    allowSystemDrive: request.allowSystemDrive,
    log: request.log,
    ...(request.signal === undefined ? {} : { signal: request.signal }),
  });
  try {
    return {
      comfyui: sandbox.comfyui,
      objectInfo: (await sandbox.get('/object_info')) as RawObjectInfo,
    };
  } finally {
    request.log(
      `stopping the sandbox engine (launcher ${String(sandbox.pids.launcher)}, interpreter ${String(sandbox.pids.engine)})`,
    );
    await sandbox.stop();
  }
};

/** What `node-list.json` holds: the install it was captured for, and the list. */
const NodeListFileSchema = z.object({
  /** The ComfyUI commit and the lock's sha256 the list was captured on: the install's record names the same pair. */
  commit: z.string().min(1),
  lockSha256: z.string().min(1),
  capturedAt: z.iso.datetime(),
  list: z.object({
    comfyui: z.string(),
    classes: z.array(z.string()),
    apiNodes: z.array(z.string()),
    specs: z.record(z.string(), z.unknown()),
  }),
});

type NodeListFile = z.infer<typeof NodeListFileSchema>;

/** The install a list is for. */
export interface NodeListFor {
  readonly commit: string;
  readonly lockSha256: string;
}

/** Writes the list a capture returned for the install `of`, whole classes with their specs, atomically. */
export async function writeNodeList(
  home: string,
  of: NodeListFor,
  capture: NodeListCapture,
  now: Date = new Date(),
): Promise<void> {
  const file: NodeListFile = {
    ...of,
    capturedAt: now.toISOString(),
    list: reduceObjectInfo(capture.comfyui, capture.objectInfo, {
      all: true,
    }) as NodeListFile['list'],
  };
  await writeAtomic(join(home, NODE_LIST_FILE), JSON.stringify(file));
}

/** The files read, by path: the list is megabytes, a catalog read asks for it often, and a new capture replaces the file. */
const READ_FILES = new Map<string, { identity: string; file: NodeListFile }>();

/** How many homes' lists are kept (the studio has one; a test or a moved folder adds a few). */
const KEPT_LISTS = 3;

/** The file at `path`, parsed; read again only when it is another file than the last read. `undefined` when absent or not a list. */
async function fileOf(path: string): Promise<NodeListFile | undefined> {
  const stats = await stat(path, { bigint: true }).catch(() => undefined);
  if (stats === undefined) {
    READ_FILES.delete(path);
    return undefined;
  }
  const identity = `${String(stats.ino)}:${String(stats.size)}:${String(stats.mtimeNs)}`;
  const kept = READ_FILES.get(path);
  if (kept?.identity === identity) {
    return kept.file;
  }
  let parsed;
  try {
    parsed = NodeListFileSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));
  } catch {
    parsed = undefined; // a cut-off write or a hand edit reads as no list: the bundled one serves
  }
  if (parsed?.success !== true) {
    READ_FILES.delete(path);
    return undefined;
  }
  if (READ_FILES.size >= KEPT_LISTS) {
    READ_FILES.delete(READ_FILES.keys().next().value ?? path);
  }
  READ_FILES.set(path, { identity, file: parsed.data });
  return parsed.data;
}

/** An engine node list with a name that tells it from another capture (or from the list that ships with the app). */
export interface EngineNodeList {
  /** Names the capture (the install it is for and when): another capture is another id. */
  readonly id: string;
  readonly info: ObjectInfoFixture;
}

/** Whether the home's record names the install the file was captured for. */
const isFor = async (home: string, file: NodeListFor): Promise<boolean> => {
  const record = await readInstallRecord(join(home, 'install.json'));
  return (
    recordHas(record, ['comfyui', 'commit'], file.commit) &&
    recordHas(record, ['lock', 'sha256'], file.lockSha256)
  );
};

/**
 * The list the engine of `home` was captured with, or `undefined` when the home has none, its file does not read, or it was
 * captured for another install than the one now recorded (an update or a rollback replaced the engine; the file goes with the home).
 */
export async function readNodeList(home: string): Promise<EngineNodeList | undefined> {
  const file = await fileOf(join(home, NODE_LIST_FILE));
  if (file === undefined || !(await isFor(home, file))) {
    return undefined;
  }
  return {
    id: `${file.commit.slice(0, 8)}.${file.lockSha256.slice(0, 8)}.${file.capturedAt}`,
    info: file.list as unknown as ObjectInfoFixture,
  };
}

/** Whether `home` already holds a list captured for the install `of` (the install and a sync skip the capture then). */
export async function hasNodeListFor(home: string, of: NodeListFor): Promise<boolean> {
  const file = await fileOf(join(home, NODE_LIST_FILE));
  return file?.commit === of.commit && file.lockSha256 === of.lockSha256;
}

/** Removes the sandbox folder an interrupted capture may have left (it is ours: `<home>/cache/tmp/node-list`). */
export const clearSandboxDir = (dir: string): Promise<void> =>
  rm(dir, { recursive: true, force: true });
