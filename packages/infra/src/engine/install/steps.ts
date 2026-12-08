import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { AppError, sameFolder, TorchDeviceSchema } from '@onart/contracts';

import { writeAtomic } from '../../files/atomic-file.ts';
import { failureKindOfOutput } from './failure.ts';
import { fetchFiles, packageFileOf, pythonFileOf } from './fetch-files.ts';
import { BUILD_ARGS, BUILD_CONSTRAINTS, PYTHON_VERSION, verifyScript } from './pins.ts';
import { recordedPacksOf } from './engine-pins.ts';
import { parseRecord, renderTemplate } from './helpers.ts';
import { captureInSandbox, clearSandboxDir, hasNodeListFor, writeNodeList } from './node-list.ts';
import { lockSha256, recordedBuild, recordHas, recordNames, writeInstallRecord } from './record.ts';
import { syncResources } from './resources.ts';
import { basePythonDir, trackedFiles } from './tracked.ts';
import { supplyVcRuntime, vcRuntimeMissing, vcRuntimeNote } from './vc-runtime.ts';
import { touchWheels } from './wheels-leftovers.ts';
import {
  lockFilesProblem,
  PYTHON_ARCHIVE_FILE,
  readPythonArchive,
  readWheelList,
  wheelListFile,
} from './wheel-list.ts';

import type { InstallContext } from './context.ts';
import type { TorchDevice } from '@onart/contracts';

/** How a step ended. */
export type StepState = 'done' | 'skipped';

/** Copies the tracked engine files from the app's resources into the home. */
export const copyResources = async (ctx: InstallContext): Promise<StepState> => {
  const changed = await syncResources(ctx.resources, ctx.home, !ctx.dryRun);
  if (changed.length === 0) {
    ctx.note('resources', 'in place, skipped');
    return 'skipped';
  }
  const verb = ctx.dryRun ? 'would copy' : 'copied';
  ctx.note('resources', `${verb} ${String(changed.length)} file(s): ${changed.join(', ')}`);
  return 'done';
};

/** True when the resources are the home itself (the repo layout): nothing to copy. */
export const resourcesInPlace = (ctx: InstallContext): boolean =>
  sameFolder(resolve(ctx.resources), resolve(ctx.home));

/**
 * uv's managed CPython of the pinned version, under `<home>\python`. The archive comes through the file source into a mirror
 * folder (`<release>\<file>`), and uv installs from that mirror offline, checking the archive's hash itself.
 */
const installPython = async (ctx: InstallContext): Promise<StepState> => {
  const dir = ctx.layout.pythonDir;
  const found = await readdir(dir).catch(() => [] as string[]);
  if (found.some((name) => name.startsWith(`cpython-${PYTHON_VERSION}-`))) {
    ctx.note('python', 'present, skipped');
    return 'skipped';
  }
  const archive = await readPythonArchive(ctx.file(PYTHON_ARCHIVE_FILE));
  if (ctx.dryRun) {
    ctx.note('python', `would fetch ${archive.file} (${megabytes(archive.size)})`);
  } else {
    const folder = join(ctx.layout.pythonMirror, archive.release);
    await fetchFiles(ctx, 'python', [pythonFileOf(archive)], folder);
  }
  const flags = ['--install-dir', dir, '--no-registry', '--no-bin'];
  // `--offline` among the command's own words: the gate's fetch check reads it there
  await ctx.exec('python', ctx.uv, ['python', 'install', PYTHON_VERSION, '--offline', ...flags]);
  return 'done';
};

const megabytes = (bytes: number): string => `${(bytes / 1024 ** 2).toFixed(0)} MB`;

/**
 * Puts the Visual C++ runtime beside the base Python when the PC lacks it, so torch's loader finds it (a clean Windows has none).
 * Nothing is copied when the system folder or the Python's folder holds it; with no bundled runtime (a dev run) the step notes it
 * and goes on. A copy counts as a change: the record is made again and lists the files, and the packages and torch are checked again.
 */
const supplyRuntime = async (ctx: InstallContext): Promise<boolean> => {
  const target = await basePythonDir(ctx.layout);
  if (target === undefined) return false; // a dry run that installed no Python: nothing to put the files beside
  const { vcDir, systemDir } = ctx.options;
  if (!vcRuntimeMissing(target, systemDir)) return false;
  if (ctx.dryRun) {
    ctx.note('python', 'would copy the Visual C++ runtime beside the Python');
    return false;
  }
  if (vcDir !== undefined) await ctx.beginChange(); // the record goes before a change, as for any command
  const outcome = await supplyVcRuntime({ vcDir, target, systemDir });
  const note = vcRuntimeNote(outcome);
  if (note !== undefined) ctx.note('python', note);
  return outcome.state === 'copied';
};

/** The python step: uv's managed CPython, then the runtime beside it where the PC lacks one. */
export const ensurePython = async (ctx: InstallContext): Promise<StepState> => {
  const installed = await installPython(ctx);
  const copied = await supplyRuntime(ctx);
  return installed === 'done' || copied ? 'done' : 'skipped';
};

/** The `home` line of `<venv>\\pyvenv.cfg`: the interpreter the venv launcher really starts. */
const venvBase = async (venvDir: string): Promise<string | undefined> => {
  const text = await readFile(join(venvDir, 'pyvenv.cfg'), 'utf8').catch(() => '');
  const line = /^home\s*=\s*(.+?)\s*$/im.exec(text);
  return line?.[1];
};

const insideFolder = (folder: string, path: string): boolean => {
  const rel = relative(resolve(folder).toLowerCase(), resolve(path).toLowerCase());
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

/**
 * The venv on the managed Python; an existing one on another Python, or one whose
 * `pyvenv.cfg` points outside the home (a hand-copied home), is refused. */
export const ensureVenv = async (ctx: InstallContext): Promise<StepState> => {
  const { venvDir, venvPython } = ctx.layout;
  if (!existsSync(venvPython)) {
    // only-managed: UV_PYTHON_PREFERENCE
    await ctx.exec('venv', ctx.uv, ['venv', venvDir, '--offline', '--python', PYTHON_VERSION]);
    return 'done';
  }
  const probe = ['-I', '-c', 'import sys; print(sys.version.split()[0])'];
  const found = await ctx.probe(venvPython, probe);
  const details = { why: 'foreign-folder' };
  if (found !== PYTHON_VERSION) {
    const message = `${venvDir} has Python ${found ?? '?'}, not ${PYTHON_VERSION}; trash it`;
    throw new AppError('INVALID_INPUT', message, { details });
  }
  const base = await venvBase(venvDir);
  if (base !== undefined && !insideFolder(ctx.home, base)) {
    const message = `${venvDir} runs the Python of ${base}, another engine folder; trash it`;
    throw new AppError('INVALID_INPUT', message, { details });
  }
  ctx.note('venv', 'present, skipped');
  return 'skipped';
};

/**
 * Checks that the build's lock and its file list are shipped and agree: every pin of the lock and of the build constraints has a
 * file in the list that the lock allows. An install never compiles a lock and never asks an index; a re-lock is a separate, deliberate
 * act, and the list is written again after it.
 */
export const checkLock = async (ctx: InstallContext): Promise<StepState> => {
  const { lock } = ctx.torch;
  const folder = dirname(ctx.file(lock));
  const problem = await lockFilesProblem(folder, lock, BUILD_CONSTRAINTS);
  if (problem !== undefined) {
    throw new AppError('INVALID_INPUT', `the lock does not serve an install: ${problem}`, {
      details: { problems: [{ kind: 'resources' }] },
    });
  }
  ctx.note('lock', `${lock} and its file list agree`);
  return 'skipped';
};

/**
 * `uv pip sync` of the lock into the venv, hashes required, offline: the build's wheels come first through the file source into a
 * folder, and uv installs from that folder alone. Skipped when nothing changed before it and install.json already names this lock
 * and this ComfyUI commit; otherwise install.json is gone before the sync starts (`exec` drops it) and written after the check.
 */
export const syncPackages = async (ctx: InstallContext): Promise<StepState> => {
  const sha = await lockSha256(ctx.file(ctx.torch.lock));
  const { record } = ctx.state;
  const current =
    !ctx.state.changed &&
    recordNames(record, { build: ctx.build, commit: ctx.pinned().comfyui.commit, lock: sha }) &&
    existsSync(ctx.layout.venvPython);
  if (current) {
    ctx.note('packages', 'in sync with the lock, skipped');
    return 'skipped';
  }
  const { lock } = ctx.torch;
  const list = await readWheelList(ctx.file(wheelListFile(lock)));
  if (ctx.dryRun) {
    const total = list.files.reduce((sum, file) => sum + file.size, 0);
    ctx.note('packages', `would fetch ${String(list.files.length)} files (${megabytes(total)})`);
  } else {
    const files = list.files.map((file) => packageFileOf(ctx, file));
    await fetchFiles(ctx, 'packages', files, ctx.layout.wheelsDir);
    await touchWheels(ctx.layout.wheelsDir);
  }
  const target = ['--python', ctx.layout.venvPython, '--require-hashes', '--strict'];
  const local = ['--no-index', '--find-links', ctx.layout.wheelsDir];
  // `--offline` among the command's own words: the gate's fetch check reads it there
  const args = ['pip', 'sync', lock, ...target, '--offline', ...local, ...BUILD_ARGS];
  await ctx.exec('packages', ctx.uv, args);
  return 'done';
};

/** Renders `extra_model_paths.yaml` from the template, which names no model folder: the server writes the studio's own before each start. */
export const writeModelPaths = async (ctx: InstallContext): Promise<StepState> => {
  const template = await readFile(ctx.file('model-paths.template.yaml'), 'utf8');
  const text = renderTemplate(template, { CUSTOM_NODES: join(ctx.home, 'custom_nodes') });
  const current = await readFile(ctx.layout.modelPaths, 'utf8').catch(() => undefined);
  if (current === text) {
    ctx.note('model-paths', 'up to date, skipped');
    return 'skipped';
  }
  if (ctx.dryRun) {
    ctx.note('model-paths', 'would write it from model-paths.template.yaml');
    return 'done';
  }
  await writeAtomic(ctx.layout.modelPaths, text);
  return 'done';
};

/** True when install.json is intact and nothing changed since: torch needs no second look. */
const recordCurrent = (ctx: InstallContext): boolean =>
  !ctx.state.changed &&
  recordedBuild(ctx.state.record) === ctx.build &&
  recordHas(ctx.state.record, ['paths', 'home'], ctx.home) &&
  recordHas(ctx.state.record, ['paths', 'uvCacheDir'], ctx.uvCacheDir);

/**
 * What the torch check ran on, from its report: the device with its name and total memory, or null when torch saw none (or
 * the tiny operation on it failed).
 */
const deviceOf = (report: Record<string, unknown>): TorchDevice | null => {
  const parsed = TorchDeviceSchema.safeParse(report.device);
  return parsed.success ? parsed.data : null;
};

/**
 * Imports torch in the venv and looks for the build's device, running one tiny operation on it. It refuses nothing: a PC
 * where torch sees no device installs all the same, noted, and the engine runs on the processor.
 */
export const verifyTorch = async (ctx: InstallContext): Promise<StepState> => {
  if (recordCurrent(ctx)) {
    ctx.note('torch', 'checked by the last install, skipped');
    return 'skipped';
  }
  const python = ctx.layout.venvPython;
  if (ctx.dryRun) {
    ctx.note('torch', `would run: ${python} -I -c <import torch; print versions>`);
    return 'done';
  }
  const result = await ctx.options.run({
    command: python,
    args: ['-I', '-c', verifyScript(ctx.torch.verify)],
    cwd: ctx.home,
    env: ctx.env,
    ...(ctx.options.signal === undefined ? {} : { signal: ctx.options.signal }),
  });
  const report = result.code === 0 ? parseRecord(result.stdout.trim()) : undefined;
  if (report === undefined) {
    const why = failureKindOfOutput(result.stderr);
    throw new AppError(
      'ENGINE_FAILED',
      `importing torch in the engine venv failed:\n${result.stderr.slice(-2000)}`,
      { details: { kind: 'other', step: 'torch', ...(why === undefined ? {} : { why }) } },
    );
  }
  ctx.note('torch', JSON.stringify(report));
  const device = deviceOf(report);
  if (device === null && ctx.torch.verify !== 'none') {
    ctx.note('torch', 'warning: torch sees no device; the engine will run on the processor');
  }
  ctx.state.torch = { ...report, build: ctx.build, device };
  return 'done';
};

/**
 * Asks the engine just installed for its node list and keeps it in the home (`node-list.json`), so the catalog follows the
 * engine and not the app. Skipped when nothing changed and the home holds a list captured for this commit and lock. A capture that
 * fails fails nothing: a note says so and the list that ships with the app serves. Only a cancel ends the install here.
 */
export const captureNodeListStep = async (ctx: InstallContext): Promise<StepState> => {
  const of = {
    commit: ctx.pinned().comfyui.commit,
    lockSha256: await lockSha256(ctx.file(ctx.torch.lock)),
  };
  if (!ctx.state.changed && !ctx.state.recordStale && (await hasNodeListFor(ctx.home, of))) {
    ctx.note('node-list', 'captured by the last install, skipped');
    return 'skipped';
  }
  if (ctx.dryRun) {
    ctx.note('node-list', 'would start the engine on the processor and write its node list');
    return 'done';
  }
  const dir = join(ctx.layout.tmpDir, 'node-list');
  try {
    await clearSandboxDir(dir);
    const capture = await (ctx.options.captureNodeList ?? captureInSandbox)({
      home: ctx.home,
      dir,
      env: ctx.env,
      allowSystemDrive: ctx.systemDrive === undefined,
      ...(ctx.options.signal === undefined ? {} : { signal: ctx.options.signal }),
      log: (line) => {
        ctx.note('node-list', line);
      },
    });
    await writeNodeList(ctx.home, of, capture);
    const classes = String(Object.keys(capture.objectInfo).length);
    ctx.note('node-list', `${classes} classes (ComfyUI ${capture.comfyui})`);
    return 'done';
  } catch (error) {
    ctx.checkAbort();
    const why = error instanceof Error ? error.message : String(error);
    ctx.note('node-list', `warning: no node list was captured (${why}); the app's own list serves`);
    await clearSandboxDir(dir).catch(() => undefined); // our own folder: one that stays is cleared by the next capture
    return 'skipped';
  }
};

/**
 * How ComfyUI came into the home: a checkout the record already named at the pinned commit and not as an archive is a `git`
 * one (the first installs were, and stay as they are); anything this run fetched is an `archive`.
 */
const checkoutSource = (ctx: InstallContext): 'git' | 'archive' =>
  recordHas(ctx.state.record, ['comfyui', 'commit'], ctx.pinned().comfyui.commit) &&
  ctx.state.record?.source !== 'archive'
    ? 'git'
    : 'archive';

/** Writes `<home>\install.json` atomically: what is installed, from which lock, how to launch. */
export const writeRecord = async (ctx: InstallContext): Promise<StepState> => {
  if (recordCurrent(ctx) && !ctx.state.recordStale) {
    ctx.note('record', 'unchanged, skipped');
    return 'skipped';
  }
  if (ctx.dryRun) {
    ctx.note('record', 'would write it');
    return 'done';
  }
  const pins = ctx.pinned();
  const record = {
    installedAt: new Date().toISOString(),
    source: checkoutSource(ctx),
    comfyui: { tag: pins.comfyui.tag, commit: pins.comfyui.commit },
    packs: recordedPacksOf(pins),
    lock: { sha256: await lockSha256(join(ctx.home, ctx.torch.lock)), lineEndings: 'lf' },
    files: await trackedFiles(ctx.layout),
    uv: ctx.state.uv ?? null,
    // a record made again only for a pack added in place keeps the torch report of its venv, which was not checked again
    torch: ctx.state.torch ?? ctx.state.record?.torch ?? null,
    paths: {
      home: ctx.home,
      uvCacheDir: ctx.uvCacheDir,
      python: ctx.layout.venvPython,
      launch: join(ctx.home, 'launch.py'),
      comfyDir: ctx.layout.comfyDir,
      modelPaths: ctx.layout.modelPaths,
    },
  };
  await mkdir(ctx.home, { recursive: true });
  await writeInstallRecord(ctx.layout.installRecord, record);
  return 'done';
};
