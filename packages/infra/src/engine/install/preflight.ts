import { existsSync, realpathSync, statfsSync } from 'node:fs';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

import { engineFolderLimits } from './deepest-path.ts';
import { atLeast, driveOf, locationProblem, parseVersion } from './helpers.ts';
import { PINS_FILE, readEnginePins, readFileList, sourcesOf } from './engine-pins.ts';
import { BUILD_CONSTRAINTS, DISK, GIB, MIN_VERSIONS, REQUIRED_RESOURCES } from './pins.ts';
import { lockFilesProblem, PYTHON_ARCHIVE_FILE, readPythonArchive } from './wheel-list.ts';

import type { InstallContext } from './context.ts';
import type { TorchBuildSpec } from './pins.ts';
import type { PreflightProblem } from '@onart/contracts';

/** A refusal: the English line for the logs and the typed problem the SPA words. */
interface Refusal {
  readonly line: string;
  readonly problem: PreflightProblem;
}

/** The error of a failed check: the lines are the message, the typed problems are `details.problems`. */
const refusalError = (refusals: readonly Refusal[]): AppError =>
  new AppError('INVALID_INPUT', refusals.map((refusal) => refusal.line).join('\n  '), {
    details: { problems: refusals.map((refusal) => refusal.problem) },
  });

/** The target of a link or junction, when `path` is one and exists. */
const linkTarget = (path: string): string | undefined => {
  try {
    const real = realpathSync.native(path);
    return real.toLowerCase() === path.toLowerCase() ? undefined : real;
  } catch {
    return undefined;
  }
};

/**
 * Folders we only ever read: Comfy Desktop (base dir, models, shared models, installs), plus
 * the targets of those that are links (`Documents\ComfyUI\models` points to F:).
 */
const defaultProtectedRoots = (
  userHome: string,
  resolveLink: (path: string) => string | undefined = linkTarget,
): string[] => {
  const roots = [
    join(userHome, 'Documents', 'ComfyUI'),
    join(userHome, 'Documents', 'ComfyUI', 'models'),
    join(userHome, 'ComfyUI-Shared'),
    join(userHome, 'ComfyUI-Installs'),
  ];
  return [...roots, ...roots.map(resolveLink).filter((target) => target !== undefined)];
};

/**
 * Refuses a home or a uv cache that is on the system drive (when this install guards it), inside Comfy
 * Desktop's folders or the model folders (links resolved), before anything is written.
 * @throws AppError `INVALID_INPUT` naming each reason
 */
export const assertLocations = (ctx: InstallContext): void => {
  const rules = {
    roots: [...defaultProtectedRoots(ctx.userHome), ...(ctx.options.protectedRoots ?? [])],
    systemDrive: ctx.systemDrive,
  };
  const refusals = [
    locationProblem('engine home', ctx.home, rules, linkTarget(ctx.home)),
    locationProblem('uv cache', ctx.uvCacheDir, rules, linkTarget(ctx.uvCacheDir)),
  ]
    .filter((line) => line !== undefined)
    .map((line): Refusal => ({ line, problem: { kind: 'place' } }));
  if (refusals.length > 0) {
    throw refusalError(refusals);
  }
};

const gib = (bytes: number): string => (bytes / GIB).toFixed(1);

/** Bytes each drive takes in a fresh install of `disk`'s packages; uv hardlinks cache and venv only on one drive. */
const spaceNeeds = (
  home: string,
  uvCacheDir: string,
  disk: TorchBuildSpec['disk'],
): Map<string, number> => {
  const needs = new Map<string, number>();
  const add = (path: string, gibibytes: number): void => {
    const drive = driveOf(path) ?? path;
    needs.set(drive, (needs.get(drive) ?? 0) + gibibytes * GIB);
  };
  add(home, DISK.extras);
  add(uvCacheDir, disk.packages + disk.download);
  if (driveOf(home) !== driveOf(uvCacheDir)) add(home, disk.packages);
  return needs;
};

const statFree = (drive: string): number => {
  const stats = statfsSync(`${drive}\\`);
  return stats.bavail * stats.bsize;
};

/** Reports free space against the estimate; returns one problem per drive that is short. */
const checkSpace = (ctx: InstallContext): Refusal[] => {
  const problems: Refusal[] = [];
  const free = ctx.options.freeSpace ?? statFree;
  for (const [drive, bytes] of spaceNeeds(ctx.home, ctx.uvCacheDir, ctx.torch.disk)) {
    const available = free(drive);
    const required = bytes + DISK.margin * GIB;
    const need = `~${gib(bytes)} GiB + ${String(DISK.margin)} GiB margin`;
    const verdict = available >= required ? 'ok' : 'SHORT';
    ctx.note('preflight', `${drive} ${gib(available)} GiB free, needs ${need}: ${verdict}`);
    if (available < required) {
      problems.push({
        line: `not enough space on ${drive}: ${gib(required)} GiB needed`,
        problem: { kind: 'space', drive, needGb: Math.ceil(required / GIB) },
      });
    }
  }
  return problems;
};

/**
 * Checks uv: it starts, and when it is the one on PATH (the repo's own studio) it is not older than the minimum. The uv an
 * installed app ships is its own, pinned: no floor.
 */
const checkUv = async (ctx: InstallContext, problems: Refusal[]): Promise<void> => {
  const banner = await ctx.probe(ctx.uv, ['--version']);
  ctx.note('preflight', banner ?? 'uv: NOT FOUND');
  if (banner === undefined) {
    problems.push({
      line: ctx.options.uvExe === undefined ? 'uv is not on PATH' : `${ctx.uv} does not start`,
      problem: { kind: 'tool-missing', tool: 'uv' },
    });
    return;
  }
  if (ctx.options.uvExe === undefined) {
    ctx.state.uv = banner;
    const found = parseVersion(banner);
    const minimum = MIN_VERSIONS.uv;
    if (found === undefined || !atLeast(found, minimum)) {
      problems.push({
        line: `uv ${minimum} or newer is needed, found: ${banner}`,
        problem: { kind: 'tool-old', tool: 'uv', minimum },
      });
      return;
    }
  }
  await checkPythonRelease(ctx, banner, problems);
};

/**
 * Checks that the uv installs the pinned Python archive: which release of a Python build a uv takes from its mirror is part of the
 * uv, so a uv other than the one the pin was written with would look for a file the install did not fetch.
 */
const checkPythonRelease = async (
  ctx: InstallContext,
  banner: string,
  problems: Refusal[],
): Promise<void> => {
  const file = join(ctx.resources, PYTHON_ARCHIVE_FILE);
  const archive = existsSync(file)
    ? await readPythonArchive(file).catch(() => undefined)
    : undefined;
  if (archive === undefined) return; // missing or unreadable: named by the resources check
  const args = ['python', 'list', archive.version, '--only-downloads', '--offline'];
  const listed = await ctx.probe(ctx.uv, [...args, '--output-format', 'json']);
  if (listed === undefined || listed.includes(`/${archive.release}/`)) return;
  problems.push({
    line: `${banner} installs Python ${archive.version} from another release than the pinned ${archive.release}; use uv ${archive.uv}`,
    problem: { kind: 'tool-old', tool: 'uv', minimum: archive.uv },
  });
};

/** Checks that the build's lock and its file list, as the resources ship them, agree: nothing is fetched for a lock they do not serve. */
const checkLockFiles = async (ctx: InstallContext, problems: Refusal[]): Promise<void> => {
  const problem = await lockFilesProblem(ctx.resources, ctx.torch.lock, BUILD_CONSTRAINTS);
  if (problem !== undefined) {
    problems.push({
      line: `the lock does not serve an install: ${problem}`,
      problem: { kind: 'resources' },
    });
  }
};

/**
 * Reads the pins file and checks that every source in it has its file list; a file that is missing or not what it says reads
 * as a missing engine file of the app.
 */
const checkPins = async (ctx: InstallContext, problems: Refusal[]): Promise<void> => {
  if (!existsSync(join(ctx.resources, PINS_FILE))) return; // already named as missing
  try {
    const pins = await readEnginePins(ctx.resources);
    for (const source of sourcesOf(pins)) await readFileList(ctx.resources, source.commit);
    ctx.state.pins = pins;
  } catch (error) {
    problems.push({
      line: `${PINS_FILE} or its file lists are not usable: ${error instanceof Error ? error.message : String(error)}`,
      problem: { kind: 'resources' },
    });
  }
};

/**
 * Checks that a new engine home is short enough for the deepest path the install writes in it (the figure the installer's folder
 * page judges the folder for engines and models by, {@link engineFolderLimits}). An update of an engine that stands is not judged:
 * what it holds was written. A resource that cannot be read is named by the resources check.
 */
const checkHomeLength = async (ctx: InstallContext, problems: Refusal[]): Promise<void> => {
  const limits = await engineFolderLimits(ctx.resources).catch(() => undefined);
  if (limits === undefined || ctx.home.length <= limits.home) return;
  problems.push({
    line: `the engine folder ${ctx.home} is too long: the install writes paths ${String(ctx.home.length - limits.home)} characters past the Windows limit; at most ${String(limits.home)} characters`,
    problem: { kind: 'long', path: ctx.home, max: limits.home },
  });
};

/**
 * The checks before any change: uv starts (and on PATH is new enough), the tracked engine files and the pins with their file
 * lists are present in the resources, and free space on each drive (a fresh install only).
 * @throws AppError `INVALID_INPUT` listing every problem, typed in `details.problems`
 */
export const preflight = async (ctx: InstallContext): Promise<void> => {
  const problems: Refusal[] = [];
  for (const file of REQUIRED_RESOURCES) {
    if (!existsSync(join(ctx.resources, file)))
      problems.push({
        line: `${join(ctx.resources, file)} is missing`,
        problem: { kind: 'resources' },
      });
  }
  await checkPins(ctx, problems);
  await checkLockFiles(ctx, problems);
  await checkUv(ctx, problems);
  if (existsSync(ctx.layout.venvPython)) {
    ctx.note('preflight', 'venv exists: an update, space not checked');
  } else {
    await checkHomeLength(ctx, problems);
    if (problems.length === 0) problems.push(...checkSpace(ctx));
  }
  if (problems.length > 0) {
    throw refusalError(problems);
  }
};
