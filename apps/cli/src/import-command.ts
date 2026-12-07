import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';

import {
  DEFAULT_THREAD_SLUG,
  FramesImportResultSchema,
  MAX_IMPORT_BYTES,
  packCalls,
  resolvePathArg,
  ThreadSchema,
} from '@onart/contracts';

import { CliAbort, invalidInput } from './failure.ts';
import { findProject, projectSlugOf, slugOf } from './run-command.ts';
import { cliAuthorOf } from './run-input.ts';
import { ask, askChange, succeed } from './studio-call.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { Author, FrameImportItem, Project, Thread } from '@onart/contracts';

/** What `onart import` takes besides the files. */
export interface ImportFlags {
  readonly project?: string | undefined;
  /** `--thread`: a thread slug, created on first use; absent: the project's `main`. */
  readonly thread?: string | undefined;
  /** `--author`: `user` or `agent:<name>` (default `agent:cli`). */
  readonly author?: string | undefined;
}

/** A file of the command line: its name and the Windows path the CLI reads it from. */
interface Picked {
  readonly name: string;
  readonly path: string;
  readonly size: number;
}

/**
 * Reads the typed paths and their sizes before any call.
 * @throws {RangeError} for a path that cannot be read as a file.
 */
async function pickFiles(paths: readonly string[], io: CliEnvironment): Promise<Picked[]> {
  const picked: Picked[] = [];
  for (const typed of paths) {
    const { win } = resolvePathArg(typed, { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME });
    try {
      const info = await stat(win);
      if (!info.isFile()) {
        throw new RangeError(`${typed} is not a file`);
      }
      picked.push({ name: basename(win), path: win, size: info.size });
    } catch (error) {
      if (error instanceof RangeError) {
        throw error;
      }
      throw new RangeError(`Cannot read ${typed}`, { cause: error });
    }
  }
  return picked;
}

/** Where `frames.import` puts the files and who acts. */
interface Target {
  readonly projectId: Project['id'];
  readonly threadId: Thread['id'] | undefined;
  readonly author: Author;
}

/**
 * The bytes of `file` as the call sends them.
 * @throws {CliAbort} when the file went away or is locked since it was checked: stdout keeps its one JSON object.
 */
async function bodyOf(file: Picked): Promise<File> {
  try {
    return new File([new Uint8Array(await readFile(file.path))], file.name);
  } catch (error) {
    throw new CliAbort(
      invalidInput(`Cannot read ${file.path}: ${error instanceof Error ? error.message : ''}`),
    );
  }
}

/** Sends `files` in calls of at most 20 files and 200 MiB, one after the other: the items in file order and the import turns made. */
async function sendAll(
  ctx: StudioContext,
  target: Target,
  files: readonly Picked[],
): Promise<{ items: FrameImportItem[]; turnIds: string[] }> {
  const items: FrameImportItem[] = [];
  const turnIds: string[] = [];
  for (const call of packCalls(files)) {
    const bodies = await Promise.all(call.map(bodyOf));
    const result = await askChange(
      ctx,
      'frames.import',
      FramesImportResultSchema,
      (client, options) =>
        client.frames.import(
          {
            projectId: target.projectId,
            ...(target.threadId === undefined ? {} : { threadId: target.threadId }),
            author: target.author,
            files: bodies,
          },
          options,
        ),
    );
    items.push(...result.items);
    if (result.turnId !== null) {
      turnIds.push(result.turnId);
    }
  }
  return { items, turnIds };
}

/**
 * `onart import <file…> --project <slug> [--thread <slug>] [--author a]`: brings pictures from outside into a project as
 * frames of their own (`frames.import`, the user's gallery paste, drop and picker do the same). The files go in calls of at most
 * 20 files and 200 MiB, one after the other; the same bytes again answer the frame that is there (`existing`), a file the studio
 * refuses (not PNG, JPEG, WebP, TIFF, AVIF or a still GIF, broken, over 200 MiB) is `refused` with its reason and the rest still go in. The answer is
 * `{ projectId, threadId?, turnIds, items }`, one item per file in the order given. Every path is checked before the first call;
 * a run where no file was added or found is `INVALID_INPUT` (exit 1) with the items in `details`.
 * @throws {CliAbort} when a studio call fails (the calls before it stay done).
 */
export async function importCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  paths: readonly string[],
  flags: ImportFlags,
): Promise<CliOutcome> {
  let picked: Picked[];
  let projectSlug: string;
  let threadSlug: string | undefined;
  let author: Author;
  try {
    projectSlug = projectSlugOf(flags.project);
    threadSlug =
      flags.thread === undefined ? undefined : slugOf(flags.thread, DEFAULT_THREAD_SLUG, 'thread');
    author = cliAuthorOf(flags.author, ctx.author);
    picked = await pickFiles(paths, io);
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message);
    }
    throw error;
  }
  const project = await findProject(ctx, projectSlug);
  const thread =
    threadSlug === undefined
      ? undefined
      : await ask(ctx, 'threads.ensure', ThreadSchema, (client, options) =>
          client.threads.ensure({ projectId: project.id, slug: threadSlug }, options),
        );

  // a file over the studio's limit is refused here, without reading it; the rest go in calls
  const sent = await sendAll(
    ctx,
    { projectId: project.id, threadId: thread?.id, author },
    picked.filter((file) => file.size <= MAX_IMPORT_BYTES),
  );
  const arrived = [...sent.items];
  const answered = picked.flatMap((file): FrameImportItem[] => {
    const item: FrameImportItem | undefined =
      file.size > MAX_IMPORT_BYTES
        ? { kind: 'refused', name: file.name, reason: 'too-large' }
        : arrived.shift();
    return item === undefined ? [] : [item];
  });
  const result = {
    projectId: project.id,
    ...(thread === undefined ? {} : { threadId: thread.id }),
    turnIds: sent.turnIds,
    items: answered,
  };
  const added = answered.filter((item) => item.kind === 'added').length;
  const existing = answered.filter((item) => item.kind === 'existing').length;
  if (added + existing === 0) {
    return invalidInput('No file was imported: every one was refused', result);
  }
  return succeed(
    result,
    `${String(added)} added, ${String(existing)} already there, ${String(answered.length - added - existing)} refused`,
  );
}
