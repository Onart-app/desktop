import { realpath, stat, writeFile } from 'node:fs/promises';
import { win32 } from 'node:path';

import {
  resolvePathArg,
  SHEET_FRAMES_MAX,
  TurnSheetInputSchema,
  TurnSheetSchema,
} from '@onart/contracts';

import { CliAbort, invalidInput, isFailure } from './failure.ts';
import { ask, succeed } from './studio-call.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { PathPair } from '@onart/contracts';

/** What `onart sheet` was given besides the ids. */
export interface SheetFlags {
  /** `--out`: the file to write the PNG to, any path form; absent, the sheet is not saved (the MCP door shows it). */
  readonly out?: string | undefined;
}

/** True when `path` is `folder` or lies under it (Windows paths, letter case aside). */
const within = (folder: string, path: string): boolean => {
  const inside = win32.relative(win32.resolve(folder), win32.resolve(path));
  return inside === '' || (!inside.startsWith('..') && !win32.isAbsolute(inside));
};

/** `path` with every link and junction on it followed; as given when it cannot be read. */
const realOf = (path: string): Promise<string> => realpath(path).catch(() => path);

/**
 * The Windows path a sheet is written to, or the refusal: a path under the studio's data folder, as typed or through a link
 * or junction (an agent stays out of Onart's folders), a folder that does not exist, or a folder in the file's place. The
 * data folder is known only to a CLI that runs from the repo (`io.dataDir`).
 */
async function sheetTarget(io: CliEnvironment, typed: string): Promise<PathPair | CliFailure> {
  let pair: PathPair;
  try {
    pair = resolvePathArg(typed, { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME });
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message, { out: typed });
    }
    throw error;
  }
  const inData = (): CliFailure =>
    invalidInput("out is inside Onart's data folder: name a place of your own", { out: typed });
  if (io.dataDir !== undefined && within(io.dataDir, pair.win)) {
    return inData();
  }
  const folder = await stat(win32.dirname(pair.win)).catch(() => undefined);
  if (folder?.isDirectory() !== true) {
    return invalidInput('The folder of out does not exist: make it first', { out: typed });
  }
  const taken = await stat(pair.win).catch(() => undefined);
  if (taken?.isDirectory() === true) {
    return invalidInput('out is a folder: name the file', { out: typed });
  }
  if (io.dataDir !== undefined) {
    const real =
      taken === undefined
        ? win32.join(await realOf(win32.dirname(pair.win)), win32.basename(pair.win))
        : await realOf(pair.win);
    if (within(await realOf(io.dataDir), real)) {
      return inData();
    }
  }
  return pair;
}

/**
 * `onart sheet <trn_… | frm_……> --out <file>`: one PNG contact sheet, composed by the studio when asked and kept by nobody but
 * the caller (the studio writes none): of one turn's active frames in request order, or of the frames named, in the order named. With
 * `out` the PNG is written there (a folder that exists, never under the data folder) and the answer is `{ path, width, height,
 * frames }`; the sheet's bytes ride along as `image` for the MCP door. A saved file, never a frame. `NOT_FOUND` (exit 1) for an
 * unknown turn or frame or a turn with no frame yet.
 */
export async function sheetCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  ids: readonly string[],
  flags: SheetFlags = {},
): Promise<CliOutcome> {
  const input = TurnSheetInputSchema.safeParse(
    ids.length === 1 && ids[0]?.startsWith('trn_') === true ? { id: ids[0] } : { frameIds: ids },
  );
  if (!input.success) {
    return invalidInput(
      `"${ids.join(' ')}" is neither one turn id (trn_ and 10 characters) nor frame ids (frm_ and 10 characters, at most ${String(SHEET_FRAMES_MAX)})`,
    );
  }
  const target = flags.out === undefined ? undefined : await sheetTarget(io, flags.out);
  if (isFailure(target)) {
    return target;
  }
  const { png, width, height, frames } = await ask(
    ctx,
    'turns.sheet',
    TurnSheetSchema,
    (client, options) => client.turns.sheet(input.data, options),
  );
  const bytes = Buffer.from(png, 'base64');
  if (target !== undefined) {
    await writeFile(target.win, bytes).catch((error: unknown) => {
      throw new CliAbort(invalidInput(`Cannot write ${flags.out ?? ''}: ${String(error)}`));
    });
  }
  return {
    ...succeed(
      { ...(target === undefined ? {} : { path: target }), width, height, frames },
      target === undefined ? `sheet of ${String(frames)}` : target.win,
    ),
    image: bytes,
  };
}
