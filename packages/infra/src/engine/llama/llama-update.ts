import { lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { AppError, LLAMA_UPDATE_STEP_IDS } from '@onart/contracts';

import { ownedFolder } from '../../files/owned-folder.ts';
import { renameRetrying } from '../../files/rename-retrying.ts';
import { makeLlamaBuildReader } from '../../llm/llama-build.ts';
import { makeLlamaFlagReader } from '../../llm/llama-flags.ts';
import { supplyError, supplyOf } from '../install/archive.ts';
import { driveOf } from '../install/helpers.ts';
import { below, builtLeft, pruneEmpty } from '../install/clear-home.ts';
import { withFailureKind } from '../install/failure.ts';
import { supplyVcRuntime, vcRuntimeNote } from '../install/vc-runtime.ts';
import { unpackZip } from './zip-archive.ts';

import type { InstallBytes, LlamaUpdateStepId } from '@onart/contracts';
import type { ActFiles, BuildLeft } from '@onart/core';
import type { LlamaPin } from '../install/engine-pins.ts';

/** The folder llama-server runs from, inside the engines folder. */
export const LLAMA_FOLDER = 'llama';
/** The server's file inside it. */
export const LLAMA_EXE = 'llama-server.exe';
/** What a folder this studio unpacked carries, so it is told from one made by hand (only ours are ever removed). */
const MARKER = '.onart-llama.json';
const MARKED_FOLDER = /^llama-b\d+$/;
/** The work folder an update unpacks in before it names the build. */
const WORK_FOLDER = /^llama-b\d+\.part$/;

/** The folder an update unpacks build `build` into, beside the one in use. */
export const asideLlamaFolder = (enginesDir: string, build: number): string =>
  join(enginesDir, `${LLAMA_FOLDER}-b${String(build)}`);

/** One step of the update as it is reported. */
export interface LlamaStepEvent {
  readonly step: LlamaUpdateStepId;
  /** 1-based position among {@link LLAMA_UPDATE_STEP_IDS}. */
  readonly index: number;
  readonly total: number;
  /** The latest note of the step (what the unpack supplied). */
  readonly note?: string | undefined;
  /** The bytes of the pinned zips fetched so far, set while the download runs. */
  readonly bytes?: InstallBytes | undefined;
}

/** What the unpacked server says of itself: its build and the options its parser takes. */
export type LlamaProbe = (exe: string) => Promise<{ build: number | undefined; options: boolean }>;

/** What {@link buildLlamaAside} is built from. */
export interface LlamaUpdateOptions {
  /** The engines folder: the one in use is `llama` inside it. */
  readonly enginesDir: string;
  readonly pin: LlamaPin;
  /** The build in use (names the kept previous folder), when it is known. */
  readonly inUse?: number | undefined;
  /** Where the pinned zips come from: the studio's download chain (a row each in «Завантаження»). */
  readonly files?: ActFiles | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly onStep: (event: LlamaStepEvent) => void;
  /** Asks the unpacked server for its version and options; `--version` and `--help` of the real file by default. */
  readonly probe?: LlamaProbe | undefined;
  /** The folder of the Visual C++ runtime files an installed app ships; absent in the repo's own studio, which bundles none. */
  readonly vcDir?: string | undefined;
  /** The system folder the runtime is looked for in (default `%SystemRoot%\System32`); a test passes a fake one. */
  readonly systemDir?: string | undefined;
  /** A pause between two reports of a download's bytes, in bytes: they are not an event per chunk. */
  readonly noteEveryBytes?: number | undefined;
}

/** A folder built beside the one in use and checked; its switch is the caller's, on the GPU lane. */
export interface LlamaBuilt {
  readonly folder: string;
  readonly build: number;
  /**
   * Puts the folder in use: the one in use is renamed to its build's name (the previous, kept once; an older previous of ours goes),
   * then this one is renamed to `llama`. The caller has stopped the server first. A rename that fails (a file held) puts everything
   * back and throws. Answers the folder the build in use was renamed to (none when nothing was in use).
   */
  readonly switchIn: () => Promise<string | undefined>;
}

const exists = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    () => false,
  );

const step = (
  options: LlamaUpdateOptions,
  id: LlamaUpdateStepId,
  report: { note?: string; bytes?: InstallBytes } = {},
): void => {
  options.onStep({
    step: id,
    index: LLAMA_UPDATE_STEP_IDS.indexOf(id) + 1,
    total: LLAMA_UPDATE_STEP_IDS.length,
    ...report,
  });
};

/** The real probe: `--version` for the build, and whether `--help` lists any option. */
const realProbe: LlamaProbe = async (exe) => ({
  build: await makeLlamaBuildReader({ exe })(),
  options: (await makeLlamaFlagReader({ exe })()) !== undefined,
});

const cancelled = (): AppError => new AppError('CANCELLED', 'the llama.cpp update was cancelled');

/** A download that could not reach the server is a network failure, not a refused supply. */
const typed = (error: unknown, signal: AbortSignal | undefined): unknown => {
  if (signal?.aborted === true) {
    return cancelled();
  }
  if (error instanceof AppError && error.details?.supply === 'offline') {
    return new AppError(error.code, error.message, {
      cause: error,
      details: { ...error.details, why: 'network' },
    });
  }
  return withFailureKind(error);
};

/** The repository llama.cpp's zips come from, as a failed fetch names its source. */
const LLAMA_REPO = 'ggml-org/llama.cpp';

/** The CUDA runtime's zip of a release: its row says «CUDA runtime», the build's own zip «llama.cpp». */
const CUDART_ZIP = /^cudart-/i;

/**
 * Has the pinned zips lie in `folder` through the act's file source (the studio's download chain: a row each in «Завантаження», size and
 * sha256 held to the pin), the bytes of the two together told as the `download` step.
 * @returns the zips' paths, in the pin's order
 */
const fetchZips = async (options: LlamaUpdateOptions, folder: string): Promise<string[]> => {
  const { pin, files } = options;
  if (files === undefined) {
    throw new AppError('INTERNAL', 'the llama.cpp update was given no file source');
  }
  const total = pin.assets.reduce((sum, asset) => sum + asset.size, 0);
  const every = options.noteEveryBytes ?? 8 * 1024 ** 2;
  const received = pin.assets.map(() => 0);
  let noted = 0;
  step(options, 'download', { bytes: { done: 0, total } });
  try {
    const landed = await files.fetch({
      files: pin.assets.map((asset) => ({
        kind: 'llama',
        label: CUDART_ZIP.test(asset.name) ? { what: 'cudart' } : { what: 'llama' },
        url: asset.url,
        sha256: asset.sha256,
        bytes: asset.size,
        name: asset.name,
        owner: `llama-b${String(pin.build)}`,
      })),
      folder,
      signal: options.signal,
      onProgress: (index, progress) => {
        received[index] = progress.received;
        const done = received.reduce((sum, bytes) => sum + bytes, 0);
        if (done - noted >= every || done === total) {
          noted = done;
          step(options, 'download', { bytes: { done, total } });
        }
      },
    });
    return landed.map((file) => file.path);
  } catch (error) {
    throw supplyOf(error, LLAMA_REPO);
  }
};

/** What the folder unpacked here says it is: its build and the files the unpack wrote (none listed by a marker an older studio wrote). */
interface Marker {
  readonly build: number;
  readonly files: readonly string[] | undefined;
}

const isNames = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string');

const markerOf = async (folder: string): Promise<Marker | undefined> => {
  try {
    const parsed: unknown = JSON.parse(await readFile(join(folder, MARKER), 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || !('build' in parsed)) {
      return undefined;
    }
    const files = 'files' in parsed && isNames(parsed.files) ? parsed.files : undefined;
    return typeof parsed.build === 'number' ? { build: parsed.build, files } : undefined;
  } catch {
    return undefined; // no marker, or one we cannot read: not ours
  }
};

/** Every file below `folder`, as paths relative to it. */
const filesBelow = async (folder: string): Promise<string[]> => {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1));
};

/** Whether `folder` is a `llama-b<n>` build this studio unpacked (its name and its marker say so), never one he made by hand. */
export const isOurLlamaBuild = async (folder: string): Promise<boolean> =>
  MARKED_FOLDER.test(basename(folder)) && (await markerOf(folder)) !== undefined;

/**
 * Moves llama.cpp's folder in use from the engines folder `from` to the engines folder `to` on the same drive (one rename, no copy),
 * when it is one this studio unpacked (its marker says so) and `to` holds none yet: the engines' root changed and the assistant's
 * build follows it. A folder he made, another drive, or a folder already there leaves everything as it is.
 * @returns whether the folder moved
 */
export const carryLlama = async (from: string, to: string): Promise<boolean> => {
  const [source, target] = [join(from, LLAMA_FOLDER), join(to, LLAMA_FOLDER)];
  if (
    driveOf(source)?.toUpperCase() !== driveOf(target)?.toUpperCase() ||
    (await markerOf(source)) === undefined ||
    (await exists(target))
  ) {
    return false;
  }
  await ownedFolder(to); // the engines' root llama.cpp moves into: marked when made now
  await renameRetrying(source, target);
  return true;
};

/**
 * Removes a `llama-b<n>` build this studio unpacked ({@link isOurLlamaBuild}); a folder it did not make is left as it is. A build
 * whose marker lists the files the unpack wrote goes file by file, so a file he put there stays with its folder; a build of an older
 * marker (only our archive was unpacked there) goes whole.
 * @returns what stayed there (`{ files: 0, bytes: 0 }`: the folder is gone), or `undefined` for a folder that is not ours
 */
export const removeLlamaBuild = async (folder: string): Promise<BuildLeft | undefined> => {
  const mark = MARKED_FOLDER.test(basename(folder)) ? await markerOf(folder) : undefined;
  if (mark === undefined) {
    return undefined;
  }
  if (mark.files === undefined) {
    await rm(folder, { recursive: true, force: true });
    return { files: 0, bytes: 0 };
  }
  for (const file of mark.files) {
    const path = join(folder, file);
    if (below(folder, path)) await rm(path, { force: true });
  }
  await rm(join(folder, MARKER), { force: true }); // last: a stop in the middle leaves the list for the next try
  return builtLeft(folder, await pruneEmpty(folder));
};

/**
 * Removes the work folders (`llama-b<n>.part`) a crash left in `enginesDir`: the update that made one removes it at its end and
 * again before it starts, so any found while no update runs is an orphan. The caller has judged that no update runs.
 * @returns how many folders went
 */
export const sweepLlamaWork = async (enginesDir: string): Promise<number> => {
  const names = (await readdir(enginesDir).catch((): string[] => [])).filter((name) =>
    WORK_FOLDER.test(name),
  );
  for (const name of names) {
    await rm(join(enginesDir, name), { recursive: true, force: true });
  }
  return names.length;
};

/** The previous folders this studio unpacked, by name; none of the user's own. */
const ourPreviousFolders = async (enginesDir: string): Promise<string[]> => {
  const names = (await readdir(enginesDir).catch(() => [])).filter((name) =>
    MARKED_FOLDER.test(name),
  );
  const marked: string[] = [];
  for (const name of names) {
    if ((await markerOf(join(enginesDir, name))) !== undefined) marked.push(name);
  }
  return marked;
};

/** A name for the previous build that nothing holds: `llama-b123`, else `llama-b123-2`, … (a folder the user made by hand keeps its name). */
const freeName = async (enginesDir: string, wanted: string): Promise<string> => {
  let name = wanted;
  for (let tries = 2; await exists(join(enginesDir, name)); tries += 1) {
    name = `${wanted}-${String(tries)}`;
  }
  return name;
};

/** Switches the built folder in; see {@link LlamaBuilt.switchIn}. */
const switchFolders = async (
  options: LlamaUpdateOptions,
  aside: string,
): Promise<string | undefined> => {
  const { enginesDir } = options;
  const inUse = join(enginesDir, LLAMA_FOLDER);
  let previous: string | undefined;
  try {
    if (await exists(inUse)) {
      const wanted = options.inUse === undefined ? 'llama-old' : `llama-b${String(options.inUse)}`;
      // our own folder of that name is the older previous: it goes; one made by hand keeps its name and ours gets another. The
      // build in use may be the pinned one (a retry after a failure): its name is then the folder being switched in, which stays
      if (join(enginesDir, wanted) !== aside) {
        await removeLlamaBuild(join(enginesDir, wanted));
      }
      previous = join(enginesDir, await freeName(enginesDir, wanted));
      await renameRetrying(inUse, previous);
    }
    await renameRetrying(aside, inUse);
  } catch (error) {
    if (previous !== undefined && !(await exists(inUse))) {
      await renameRetrying(previous, inUse).catch(() => undefined); // the old one back; the error that stopped the switch is the one to report
    }
    throw withFailureKind(error);
  }
  const kept = previous === undefined ? undefined : previous.slice(enginesDir.length + 1);
  for (const name of await ourPreviousFolders(enginesDir)) {
    if (name !== kept) await removeLlamaBuild(join(enginesDir, name));
  }
  return previous;
};

/** Unpacks the pinned zips flat into `tree`, in the pin's order. */
const unpackAll = async (
  options: LlamaUpdateOptions,
  zips: readonly string[],
  tree: string,
): Promise<void> => {
  const taken = new Set<string>();
  for (const zip of zips) {
    await unpackZip(zip, tree, taken, { signal: options.signal });
  }
};

/** Fetches, unpacks and checks the pinned build into `llama-b<build>` beside the folder in use. */
const buildFolder = async (options: LlamaUpdateOptions, aside: string): Promise<void> => {
  const { pin } = options;
  const work = `${aside}.part`;
  await rm(work, { recursive: true, force: true }); // ours: an earlier run's leftover
  await ownedFolder(options.enginesDir); // the engines' root, marked when this update makes it
  await mkdir(join(work, 'zips'), { recursive: true });
  try {
    const zips = await fetchZips(options, join(work, 'zips'));
    step(options, 'unpack');
    const tree = join(work, 'tree');
    await unpackAll(options, zips, tree);
    // a PC without the runtime: the server must find it beside itself before the check starts it
    const supplied = vcRuntimeNote(
      await supplyVcRuntime({ vcDir: options.vcDir, target: tree, systemDir: options.systemDir }),
    );
    if (supplied !== undefined) step(options, 'unpack', { note: supplied });
    step(options, 'check');
    const exe = join(tree, LLAMA_EXE);
    if (!(await exists(exe))) {
      throw supplyError('unpack', `${LLAMA_EXE} is not in the pinned zips`, { file: LLAMA_EXE });
    }
    const seen = await (options.probe ?? realProbe)(exe);
    if (seen.build !== pin.build || !seen.options) {
      throw supplyError('hash', `the unpacked server is not build ${String(pin.build)}`, {
        file: LLAMA_EXE,
      });
    }
    const files = await filesBelow(tree); // everything here is ours: the unpack wrote it, so the removal knows what is not
    await writeFile(join(tree, MARKER), `${JSON.stringify({ build: pin.build, files })}\n`);
    await renameRetrying(tree, aside);
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined); // our scratch; a lock on it is cleared by the next run
  }
};

/**
 * Builds the pinned llama.cpp beside the folder in use and checks it: the zips are downloaded and held to the pin's sha256 and size,
 * unpacked flat (every entry judged first: no link, no path out of the folder, no name twice) into a work folder, the unpacked server
 * is asked for its version (the pinned build) and its options, and only then is the folder named `llama-b<build>`. The folder in use is
 * not touched: a failure or a cancel leaves it, and everything built before the check is removed. A folder of that name this studio
 * built before and that passes the check again is used as it is (an update interrupted at its switch continues from there).
 * @throws AppError `ENGINE_SUPPLY` (a file that is not the pinned one, an unsafe archive: `details.why` `supply`, or `network` when
 * the server did not answer), `ENGINE_FAILED` (`disk-full`, `blocked`), `CANCELLED`, `INVALID_INPUT` (`foreign-folder`: a folder of that
 * name that is not ours)
 */
export const buildLlamaAside = async (options: LlamaUpdateOptions): Promise<LlamaBuilt> => {
  const aside = asideLlamaFolder(options.enginesDir, options.pin.build);
  try {
    if (await exists(aside)) {
      const mark = await markerOf(aside);
      if (mark?.build !== options.pin.build) {
        throw new AppError(
          'INVALID_INPUT',
          `${aside} is not a folder this studio built; not touching it`,
          { details: { why: 'foreign-folder' } },
        );
      }
      step(options, 'check');
      const seen = await (options.probe ?? realProbe)(join(aside, LLAMA_EXE));
      if (seen.build !== options.pin.build) {
        await rm(aside, { recursive: true, force: true }); // ours, and not what it says: built again
        await buildFolder(options, aside);
      }
    } else {
      await buildFolder(options, aside);
    }
  } catch (error) {
    throw typed(error, options.signal);
  }
  return {
    folder: aside,
    build: options.pin.build,
    switchIn: () => switchFolders(options, aside),
  };
};
