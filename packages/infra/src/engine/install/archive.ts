import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { AppError } from '@onart/contracts';

import { renameRetrying } from '../../files/rename-retrying.ts';

import { readFileList } from './engine-pins.ts';
import { entryProblem, readTarGz, strippedPath } from './tar-entries.ts';

import type { ActDownloadLabel } from '@onart/contracts';
import type { ActFile } from '@onart/core';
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

/** The supply failure of each downloader reason a file of the chain can end with; any other stays the downloader's. */
const SUPPLY_OF_REASON: Readonly<Record<string, SupplyKind>> = {
  network: 'offline',
  http: 'refused',
  denied: 'refused',
  gated: 'refused',
  integrity: 'hash',
};

/**
 * What a fetch through the act's file source threw, as a source that could not be had: a network that did not answer is `offline`, a
 * server that said no is `refused`, a file that is not the pinned one is `hash`. A cancel and any other failure (the disk) stay as they are.
 */
export const supplyOf = (error: unknown, source: string): unknown => {
  if (!(error instanceof AppError) || error.code === 'CANCELLED') return error;
  const reason = error.details?.reason;
  const supply = typeof reason === 'string' ? SUPPLY_OF_REASON[reason] : undefined;
  return supply === undefined
    ? error
    : new AppError('ENGINE_SUPPLY', error.message, {
        cause: error,
        details: { ...error.details, why: 'supply', supply, source },
      });
};

/** The engine archive of `source` as the act's file source takes it: a row «Рушій ComfyUI» or «Вузли <назва>» of the install. */
const archiveFileOf = (
  ctx: InstallContext,
  spec: Pick<SourceSpec, 'label' | 'source'>,
): ActFile => {
  const label: ActDownloadLabel =
    spec.source === ctx.pinned().comfyui ? { what: 'comfy' } : { what: 'nodes', name: spec.label };
  return {
    kind: 'engine',
    label,
    url: spec.source.url,
    sha256: spec.source.sha256,
    bytes: spec.source.size,
    name: 'archive.tar.gz',
    owner: `sources-${ctx.pinned().comfyui.commit}`,
  };
};

/**
 * Has `spec.source`'s archive lie in `work` through the act's file source (the studio's download chain: a row of «Завантаження», its
 * size and sha256 checked against the pin), the bytes told to the install's meter.
 * @throws AppError `ENGINE_SUPPLY` (`offline`, `refused`, `hash`), `CANCELLED`
 */
const fetchArchive = async (
  ctx: InstallContext,
  spec: Pick<SourceSpec, 'label' | 'source'>,
  work: string,
): Promise<string> => {
  const files = ctx.options.files;
  if (files === undefined) {
    throw new AppError('INTERNAL', 'the engine install was given no file source');
  }
  const file = archiveFileOf(ctx, spec);
  ctx.bytes.announce('checkout', spec.label, file.bytes);
  try {
    const [landed] = await files.fetch({
      files: [file],
      folder: work,
      signal: ctx.options.signal,
      onProgress: (_index, progress) => {
        ctx.bytes.progress('checkout', spec.label, progress.received);
      },
    });
    ctx.bytes.finish('checkout', spec.label);
    return landed?.path ?? join(work, file.name);
  } catch (error) {
    throw supplyOf(error, spec.source.repo);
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
 * a work folder under the home's own temp through the act's file source (the studio's download chain, which holds it to the pin's
 * size and sha256), is unpacked there, and only a tree that is exactly the list is renamed into place: a cut-off or refused run
 * leaves no `dest`, and nothing is ever unpacked over a tree that exists.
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
  const tree = join(work, 'tree');
  ctx.note(
    'checkout',
    `fetching ${label} ${source.commit.slice(0, 8)} (${megabytes(source.size)})`,
  );
  const archive = await fetchArchive(ctx, spec, work);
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
