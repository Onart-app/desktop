import { mkdir, rm } from 'node:fs/promises';

import { AppError } from '@onart/contracts';

import { ownedFolder } from '../../files/owned-folder.ts';
import { rootOfHome } from '../comfy-home.ts';
import { makeWindowsProcessInfo } from '../windows-processes.ts';

import { ensureCheckout } from './checkout.ts';
import { makeInstallContext } from './context.ts';
import { withFailureKind } from './failure.ts';
import { acquireInstallLock, refuseHeldInstallLock } from './install-lock.ts';
import { assertLocations, preflight } from './preflight.ts';
import { readInstallRecord } from './record.ts';
import {
  checkLock,
  copyResources,
  ensurePython,
  ensureVenv,
  resourcesInPlace,
  syncPackages,
  verifyTorch,
  writeModelPaths,
  captureNodeListStep,
  writeRecord,
} from './steps.ts';
import { INSTALL_STEPS } from './types.ts';
import { markAsideBuild } from './work-marker.ts';

import type { InstallContext } from './context.ts';
import type { InstallLockDeps } from './install-lock.ts';
import type { StepState } from './steps.ts';
import type { InstallOptions, InstallOutcome, InstallStepId } from './types.ts';

/** Process creation time through CIM; a failed query leaves the lock held (see the lock). */
const windowsStartedAt = async (pid: number): Promise<string | undefined> =>
  (await makeWindowsProcessInfo().describe(pid))?.startedAt;

type StepFn = (ctx: InstallContext) => Promise<StepState>;

/** The checks, then the tmp folder the children write to (no change in a dry run). */
const runChecks: StepFn = async (ctx) => {
  await preflight(ctx);
  if (!ctx.dryRun) await mkdir(ctx.layout.tmpDir, { recursive: true });
  return 'done';
};

/** The steps in order; each decides for itself whether its work is already done. */
const STEP_FUNCTIONS: Readonly<Record<InstallStepId, StepFn>> = {
  preflight: runChecks,
  resources: copyResources,
  checkout: ensureCheckout,
  python: ensurePython,
  venv: ensureVenv,
  lock: checkLock,
  packages: syncPackages,
  'model-paths': writeModelPaths,
  torch: verifyTorch,
  'node-list': captureNodeListStep,
  record: writeRecord,
};

/**
 * Removes the work folders of the fetched files once the install is whole; one that cannot go is noted, never a failure. After a
 * stop or a failure they stay, so the next install fetches only what is missing; the wheels left that way are bounded by
 * `sweepWheels` and listed as cache in the disk section.
 */
const removeDownloads = async (ctx: InstallContext): Promise<void> => {
  if (ctx.dryRun) return;
  for (const folder of [ctx.layout.pythonMirror, ctx.layout.wheelsDir]) {
    await rm(folder, { recursive: true, force: true }).catch((error: unknown) => {
      ctx.note('record', `could not remove ${folder}: ${String(error)}`);
    });
  }
};

/** Runs one step between its `running` and its ending event; a failure is reported, then thrown. */
const runStep = async (
  ctx: InstallContext,
  id: InstallStepId,
  work: () => Promise<StepState>,
): Promise<StepState> => {
  ctx.checkAbort();
  ctx.emit(id, 'running');
  try {
    const state = await work();
    ctx.emit(id, state);
    return state;
  } catch (error) {
    ctx.emit(id, 'failed', error instanceof Error ? error.message : String(error));
    throw error;
  }
};

const runAll = async (ctx: InstallContext): Promise<InstallOutcome['steps']> => {
  const steps: { id: InstallStepId; state: StepState }[] = [];
  for (const id of INSTALL_STEPS) {
    if (id === 'resources' && resourcesInPlace(ctx)) {
      // The repo layout: the resources are the home. Nothing to run, nothing to print.
      ctx.emit(id, 'skipped');
      steps.push({ id, state: 'skipped' });
    } else {
      steps.push({ id, state: await runStep(ctx, id, () => STEP_FUNCTIONS[id](ctx)) });
    }
  }
  return steps;
};

/**
 * Installs, or brings up to date, the isolated ComfyUI engine in `home`: guards, tool versions and space; the tracked files copied from `resources`; the
 * pinned ComfyUI checkout; uv's managed Python and venv; the lock; `uv pip sync`; the model
 * paths; a torch + CUDA check; `install.json`. Every step skips what is already in place, so
 * a second call is quick. Commands go through `run` (no shell). `install.json` is removed
 * before the first change and written atomically last; `install.lock` stops a second install.

 * With `signal`, an abort stops only the child the runner started and rejects `CANCELLED`.
 * With `dryRun`, only read-only probes run and every change is reported as `would run …`.
 * @throws AppError `INVALID_INPUT` (a refused location, a missing or too old tool, low
 * space, a foreign checkout or venv), `CONFLICT` (another install runs), `CANCELLED`,
 * `ENGINE_FAILED` (a command failed, torch sees no GPU). A failure after the checks passed names its cause in
 * `details.why` (`InstallFailureKind`) when it is one we know.
 */
export const installEngine = async (options: InstallOptions): Promise<InstallOutcome> => {
  const ctx = makeInstallContext(options);
  assertLocations(ctx);
  const alive: InstallLockDeps =
    options.processAlive === undefined
      ? { processStartedAt: windowsStartedAt }
      : { processAlive: options.processAlive };
  if (ctx.dryRun) await refuseHeldInstallLock(ctx.layout.installLock, alive);
  const root = rootOfHome(ctx.home);
  if (root !== undefined && !ctx.dryRun) {
    await ownedFolder(root); // the engines' root, marked when this install makes it; a root that was there gets none
  }
  // the first write: a stop from here on leaves a folder the next start removes
  const unmark = await markAsideBuild(ctx.home, options.aside, ctx.dryRun);
  const lock = ctx.dryRun
    ? undefined
    : await acquireInstallLock(ctx.home, ctx.layout.installLock, alive);
  try {
    ctx.state.record = await readInstallRecord(ctx.layout.installRecord);
    const steps = await runAll(ctx); // `install.json` is its last step
    await removeDownloads(ctx);
    await unmark();
    return { dryRun: ctx.dryRun, steps };
  } catch (error) {
    if (
      options.signal?.aborted === true &&
      !(error instanceof AppError && error.code === 'CANCELLED')
    ) {
      throw new AppError('CANCELLED', 'the engine install was cancelled', { cause: error });
    }
    throw withFailureKind(error);
  } finally {
    ctx.bytes.stop();
    await lock?.release();
  }
};
