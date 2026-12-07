import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { lstat, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { AppError } from '@onart/contracts';

import { renameRetrying } from '../../files/rename-retrying.ts';
import { nodeFetch } from '../../models/node-fetch.ts';

import { readFileList } from './engine-pins.ts';
import { entryProblem, readTarGz, strippedPath } from './tar-entries.ts';

import type { InstallContext } from './context.ts';
import type { FileList, PinnedSource } from './engine-pins.ts';
import type { TarEntry } from './tar-entries.ts';

/** Why a source could not be had: the network did not answer, the server refused, a file is not the pinned one, the archive is unsafe. */
export type SupplyKind = 'offline' | 'refused' | 'hash' | 'unpack';

/** The error of a source that could not be had; `details.why` is `supply`, which the status words as «не вдалося отримати файли рушія». */
export const supplyError = (
  supply: SupplyKind,
  message: string,
  extra: Readonly<Record<string, unknown>> = {},
): AppError =>
  new AppError('ENGINE_SUPPLY', message, { details: { why: 'supply', supply, ...extra } });

/** Windows' own `tar.exe` (bsdtar): it ships with every Windows 10 since 1803, so a clean PC needs no tool of ours. */
const tarExe = (): string => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');

/** What a downloaded file is. */
export interface FileFacts {
  readonly sha256: string;
  readonly size: number;
}

/** Streams a response body to `file`, counting and hashing it on the way. */
const saveBody = async (
  stream: NonNullable<Response['body']>,
  file: string,
  {
    signal,
    maxBytes = Number.POSITIVE_INFINITY,
    onBytes,
  }: {
    signal?: AbortSignal | undefined;
    maxBytes?: number | undefined;
    onBytes?: ((received: number) => void) | undefined;
  },
): Promise<FileFacts> => {
  const hash = createHash('sha256');
  let size = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      size += chunk.length;
      onBytes?.(size);
      if (size > maxBytes) {
        done(supplyError('refused', `the archive is larger than ${String(maxBytes)} bytes`));
        return;
      }
      done(null, chunk);
    },
  });
  const body = Readable.fromWeb(stream);
  await pipeline(body, counter, createWriteStream(file), signal === undefined ? {} : { signal });
  return { sha256: hash.digest('hex'), size };
};

/**
 * The most bytes an install reads for `source`'s archive: twice its pinned size and a megabyte (a repack of the same commit
 * differs by little), so a server that streams on never fills the disk.
 */
export const archiveCeiling = (source: PinnedSource): number => source.size * 2 + 1024 ** 2;

/**
 * Downloads `source`'s archive to `file`, at most `maxBytes` of it.
 * @throws AppError `ENGINE_SUPPLY` (`offline`: no answer or a cut body; `refused`: the server said no or sent more than
 * `maxBytes`), `CANCELLED`
 */
export const downloadArchive = async (
  fetcher: typeof fetch,
  source: Pick<PinnedSource, 'url' | 'repo'>,
  file: string,
  limits: {
    readonly signal?: AbortSignal | undefined;
    readonly maxBytes?: number;
    /** Told the bytes received so far, as they arrive. */
    readonly onBytes?: ((received: number) => void) | undefined;
  } = {},
): Promise<FileFacts> => {
  const { signal, maxBytes, onBytes } = limits;
  const init = signal === undefined ? {} : { signal };
  const cancelled = (): never => {
    throw new AppError('CANCELLED', 'the engine install was cancelled');
  };
  let response: Response;
  try {
    response = await fetcher(source.url, init);
  } catch (error) {
    if (signal?.aborted === true) return cancelled();
    throw supplyError('offline', `${source.repo} could not be reached: ${String(error)}`, {
      source: source.repo,
    });
  }
  if (!response.ok || response.body === null) {
    throw supplyError('refused', `${source.url} answered ${String(response.status)}`, {
      source: source.repo,
    });
  }
  try {
    return await saveBody(response.body, file, { signal, maxBytes, onBytes });
  } catch (error) {
    if (signal?.aborted === true) return cancelled();
    if (error instanceof AppError) throw error;
    throw supplyError('offline', `${source.repo}'s download was cut off: ${String(error)}`, {
      source: source.repo,
    });
  }
};

/** Python's bytecode cache: written into a tree by any run of its code (the node list starts ComfyUI), never part of a source. */
const BYTECODE_DIR = '__pycache__';

/**
 * The files under `dir` as path (forward slashes, relative) to their size and sha256; a link or a device is not a file.
 * `skipBytecode` leaves out `__pycache__` folders: only for a tree that was checked when it was unpacked and has run since.
 */
export const hashTree = async (
  dir: string,
  skipBytecode = false,
): Promise<Map<string, FileFacts>> => {
  const found = new Map<string, FileFacts>();
  const walk = async (relative: string): Promise<void> => {
    for (const entry of await readdir(join(dir, relative), { withFileTypes: true })) {
      const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        if (skipBytecode && entry.name === BYTECODE_DIR) continue;
        await walk(path);
        continue;
      }
      const facts = await lstat(join(dir, path));
      if (!facts.isFile()) throw supplyError('hash', `${path} is not a plain file`, { file: path });
      const bytes = await readFile(join(dir, path));
      found.set(path, {
        sha256: createHash('sha256').update(bytes).digest('hex'),
        size: bytes.length,
      });
    }
  };
  await walk('');
  return found;
};

/** The first file of `found` that is not what `list` says (missing, changed or extra), or undefined when the tree is the list. */
const treeProblem = (found: Map<string, FileFacts>, list: FileList): string | undefined => {
  for (const file of list.files) {
    const have = found.get(file.path);
    if (have === undefined) return `${file.path} is missing`;
    if (have.size !== file.size || have.sha256 !== file.sha256) return `${file.path} differs`;
  }
  const listed = new Set(list.files.map((file) => file.path));
  const extra = [...found.keys()].find((path) => !listed.has(path));
  return extra === undefined ? undefined : `${extra} is not in the list`;
};

/** Why a file entry is not one of the list's at its listed size (so an archive never unpacks more than the list holds). */
const unlisted = (entry: TarEntry, sizes: ReadonlyMap<string, number>): string | undefined => {
  if (entry.kind !== 'file') return undefined;
  const path = strippedPath(entry);
  if (path === undefined) return `${entry.path} is not inside the top folder`;
  const size = sizes.get(path);
  if (size === undefined) return `${path} is not in the list`;
  return size === entry.size ? undefined : `${path} differs`;
};

/**
 * Prepares the unpack of `archive` into the new folder `into`, the archive's top folder stripped: every entry is checked first
 * (no link, no path that leaves the folder), `into` is made, and the `tar.exe` command that extracts it is returned for the
 * caller to run as a child its signal can stop.
 * @throws AppError `ENGINE_SUPPLY` (`unpack`) for an entry that must be refused
 */
export const unpackCommand = async (
  archive: string,
  into: string,
  source: PinnedSource,
  list?: FileList,
): Promise<{ command: string; args: string[] }> => {
  const refused = (problem: string): AppError =>
    supplyError('unpack', `${source.repo}'s archive is refused: ${problem}`, {
      source: source.repo,
    });
  const entries = await readTarGz(archive).catch((error: unknown) => {
    throw refused(error instanceof Error ? error.message : String(error));
  });
  const sizes =
    list === undefined ? undefined : new Map(list.files.map((file) => [file.path, file.size]));
  for (const entry of entries) {
    const problem = entryProblem(entry);
    if (problem !== undefined) throw refused(problem);
    const differs = sizes === undefined ? undefined : unlisted(entry, sizes);
    if (differs !== undefined) {
      throw supplyError('hash', `${source.repo} does not match its pin: ${differs}`, {
        source: source.repo,
        file: differs,
      });
    }
  }
  await mkdir(into, { recursive: true });
  return { command: tarExe(), args: ['-xzf', archive, '-C', into, '--strip-components=1'] };
};

/** What {@link ensureSource} is asked to have in place. */
export interface SourceSpec {
  /** A name for notes and messages: `ComfyUI`, a pack's name. */
  readonly label: string;
  readonly source: PinnedSource;
  /** The folder the source is unpacked into: a new one. */
  readonly dest: string;
  /** Whether the install record names this source at this commit. */
  readonly recorded: boolean;
  /**
   * True when the home is an engine whose record stays valid beside this source (a pinned pack it lacks): the record is not
   * dropped for the fetch, so a fetch that fails leaves the home exactly as it was, and the record is made again after the rename.
   */
  readonly holdRecord?: boolean;
}

const foreign = (dest: string, label: string, problem: string): AppError =>
  new AppError(
    'INVALID_INPUT',
    `${dest} is not the pinned ${label} (${problem}); not touching it. An update builds the pinned engine in a folder beside it`,
    { details: { why: 'foreign-folder' } },
  );

const megabytes = (bytes: number): string => `${(bytes / 1024 ** 2).toFixed(0)} MB`;

/**
 * Fetches `spec.source` into `spec.dest` (a folder that does not exist) and checks it against its file list. The archive goes to
 * a work folder under the home's own temp, is unpacked there, and only a tree that is exactly the list is renamed into place:
 * a cut-off or refused run leaves no `dest`, and nothing is ever unpacked over a tree that exists. An archive whose sha256 or
 * size differs from the pin is not refused by itself (GitHub may repack the same commit); a file that differs is.
 * An existing `dest` is accepted when the record names this commit or its files are exactly the list, and refused otherwise.
 * @returns `skipped` when the source was in place already
 * @throws AppError `ENGINE_SUPPLY` (`hash` for a file that differs), `INVALID_INPUT` (an existing folder that is not the pin)
 */
export const ensureSource = async (
  ctx: InstallContext,
  spec: SourceSpec,
): Promise<'done' | 'skipped'> => {
  const { label, source, dest } = spec;
  if (
    await lstat(dest).then(
      () => true,
      () => false,
    )
  ) {
    if (spec.recorded) {
      ctx.note('checkout', `${label} present at the pinned commit, skipped`);
      return 'skipped';
    }
    const problem = treeProblem(
      await hashTree(dest, true),
      await readFileList(ctx.resources, source.commit),
    );
    if (problem !== undefined) throw foreign(dest, label, problem);
    ctx.note('checkout', `${label} present, every file is the pinned one, skipped`);
    ctx.state.recordStale = true; // the record does not name it (a run stopped between the rename and the record): it is made again
    return 'skipped';
  }
  if (ctx.dryRun) {
    ctx.note(
      'checkout',
      `would fetch ${label} ${source.commit.slice(0, 8)} (${megabytes(source.size)})`,
    );
    return 'done';
  }
  ctx.checkAbort();
  ctx.state.recordHeld = spec.holdRecord === true;
  await ctx.beginChange();
  const work = join(ctx.layout.tmpDir, 'unpack', label);
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  try {
    await fetchInto(ctx, spec, work);
    if (ctx.state.recordHeld) ctx.state.recordStale = true;
  } finally {
    ctx.state.recordHeld = false;
    // a refused, cut-off or cancelled fetch leaves neither its archive nor its tree behind
    await removeWork(ctx, work);
  }
  return 'done';
};

/**
 * Removes a fetch's work folder. A folder that cannot go (`tar.exe` may still hold a file after a cancel) is noted and left for
 * the next fetch of the source to clear: the error that ended the fetch is what the caller must see, never this one.
 */
const removeWork = async (ctx: InstallContext, work: string): Promise<void> => {
  try {
    await rm(work, { recursive: true, force: true });
  } catch (error) {
    ctx.note('checkout', `could not remove ${work}: ${String(error)}`);
  }
};

/** Downloads, unpacks and checks `spec.source` in `work`, then renames the checked tree to `spec.dest`. */
const fetchInto = async (ctx: InstallContext, spec: SourceSpec, work: string): Promise<void> => {
  const { label, source, dest } = spec;
  const archive = join(work, 'archive.tar.gz');
  const tree = join(work, 'tree');
  ctx.note(
    'checkout',
    `fetching ${label} ${source.commit.slice(0, 8)} (${megabytes(source.size)})`,
  );
  ctx.bytes.announce('checkout', label, source.size);
  const got = await downloadArchive(ctx.options.fetch ?? nodeFetch, source, archive, {
    signal: ctx.options.signal,
    maxBytes: archiveCeiling(source),
    onBytes: (received) => {
      ctx.bytes.progress('checkout', label, received);
    },
  });
  ctx.bytes.finish('checkout', label);
  if (got.sha256 !== source.sha256 || got.size !== source.size) {
    ctx.note(
      'checkout',
      `${label}'s archive is repacked (bytes differ): checking every file instead`,
    );
  }
  const list = await readFileList(ctx.resources, source.commit);
  const tar = await unpackCommand(archive, tree, source, list);
  await ctx.exec('checkout', tar.command, tar.args);
  const problem = treeProblem(await hashTree(tree), list);
  if (problem !== undefined) {
    throw supplyError('hash', `${label} does not match its pin: ${problem}`, {
      source: source.repo,
      file: problem,
    });
  }
  await mkdir(dirname(dest), { recursive: true });
  await renameRetrying(tree, dest);
};
