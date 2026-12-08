/**
 * The engine environment of the world (the «Оточення» section and the first-run wizard): the world's installer runs on the fake
 * machine of the installer's own tests, so an install never starts git, uv or Python, and the three presets below put the
 * environment in the states every review has to look at — not installed, installing, failed. Each is the same calls the
 * SPA makes (`environment.install`, `environment.cancel`), plus the world's one file: the install record it wrote at its start.
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { AppError, INSTALL_FAILURE_KINDS } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { installedTorchOn } from '@onart/core/testing';
import { makeFakeMachine } from '@onart/infra/testing';

import type { InstallFailureKind } from '@onart/contracts';
import type { InstallOverrides } from '../../environment.ts';
import type { Switches } from './fake-network.ts';
import type { Preset } from './presets.ts';
import type { World } from './world.ts';

const GIB = 1024 ** 3;

/** The world's engines root: ComfyUI's home and llama.cpp's folder (`llama`) lie in it, as on the user's PC. */
export const worldEnginesDir = (dataDir: string): string => join(dataDir, 'engines');

/** The folder of the world's engine environment (`world.ts` writes its install record here). */
export const worldEngineHome = (dataDir: string): string =>
  join(worldEnginesDir(dataDir), 'comfy-v0.44.2');

/** What the failing tool prints for each typed cause. */
const FAILURE_OUTPUT: Readonly<Record<InstallFailureKind, string>> = {
  network: 'error sending request for url (https://download.pytorch.org/whl/cu130): dns error',
  'disk-full': 'no space left on device',
  blocked: 'access is denied',
  'runtime-missing': 'DLL load failed while importing torch',
  'foreign-folder': 'the folder holds a virtual environment of another program',
  'engine-load': 'the engine would not load after the install',
  supply: 'the archive of the engine could not be fetched',
  other: 'the package index returned something unexpected',
};

/** The causes the installer finds itself, not in a tool's output (`failure.ts` classifies the rest). */
const OWN_CAUSES: readonly InstallFailureKind[] = ['foreign-folder', 'engine-load', 'supply'];

/**
 * The installer's doors for a world: the fake machine, the caches inside the data dir and a roomy disk. The packages step
 * follows `switches.installNext` once: it waits until the install is cancelled, or fails; then the next install runs through.
 */
export const worldInstaller = (dataDir: string, switches: Switches): InstallOverrides => {
  // The cause the tool's own output names for the run going: the real exec path classifies it, as it does for uv.
  let printed: InstallFailureKind | undefined;
  const machine = makeFakeMachine({
    failing: {
      get 'uv pip sync'() {
        return printed === undefined ? undefined : 1;
      },
    },
    failureOutput: {
      get 'uv pip sync'() {
        return printed === undefined ? undefined : FAILURE_OUTPUT[printed];
      },
    },
    // the torch check finds the device of the PC the world reports (a `hardware/*` preset); the default one before any
    get device() {
      return switches.hardware === undefined
        ? undefined
        : installedTorchOn(switches.hardware).device;
    },
    before: {
      'uv pip sync': async (spec) => {
        const next = switches.installNext;
        switches.installNext = 'ok';
        const why = switches.installFailure;
        printed = undefined;
        if (next === 'fail') {
          // a cause no tool output names (the folder's owner, the engine's own load) is the installer's own error
          if (!OWN_CAUSES.includes(why)) printed = why;
          else {
            throw new AppError('ENGINE_FAILED', FAILURE_OUTPUT[why], {
              details: { kind: 'other', step: 'packages', why },
            });
          }
        }
        if (next === 'hold') {
          // uv announced its files and one has arrived: the progress line has bytes and a named open file to show
          for (const line of [
            'Downloading torch (3.2GiB)',
            'Downloading nvidia-cudnn-cu13 (700.0MiB)',
            'Downloaded nvidia-cudnn-cu13',
          ]) {
            spec.onLine?.('stderr', line);
          }
          await new Promise<never>((_resolve, reject) => {
            const stop = (): void => {
              reject(new AppError('CANCELLED', 'the install was cancelled'));
            };
            if (spec.signal?.aborted === true) stop();
            else spec.signal?.addEventListener('abort', stop, { once: true });
          });
        }
      },
    },
  });
  return {
    run: machine.run,
    uvCacheDir: join(dataDir, 'cache', 'uv'),
    userHome: join(dataDir, 'home'),
    freeSpace: () => 500 * GIB,
    processAlive: () => false,
    env: { Path: 'C:\\Windows' },
    // the world's builds stay in its own data dir, which goes with it: nothing reaches the PC's Recycle Bin
    trash: () => Promise.resolve('kept'),
  };
};

const statusOf = (world: World) => world.client.environment.status();

const waitState = (world: World, state: string, step?: string) =>
  waitFor(
    async () => {
      const status = await statusOf(world);
      // an install reads `installing` from its claim on, steps before the one that holds or fails
      return (
        status.state === state && (step === undefined || ('step' in status && status.step === step))
      );
    },
    `the environment to read ${state}${step === undefined ? '' : ` at ${step}`}`,
  );

/** The installer refuses a run while the engine runs: stop it, as `onart free --stop` does. */
const startInstall = async (world: World): Promise<void> => {
  await world.client.system.stopEngine();
  await world.client.environment.install();
};

/**
 * Brings the environment to «not installed» and publishes it: ends a run going, removes the fake home, and starts a run
 * that is cancelled at once (it clears an earlier failure, and its end is the event the open page follows).
 */
export const toNotInstalled = async (world: World): Promise<void> => {
  await world.client.environment.cancel();
  // the whole fake home goes, not its record alone: a ComfyUI folder left without a record is a foreign one to the installer
  rmSync(worldEngineHome(world.dataDir), { recursive: true, force: true });
  world.switches.installNext = 'hold';
  await startInstall(world);
  await world.client.environment.cancel();
  // the run may end before it reaches the packages step (it first reads the PC for its build): the hold it did not use goes
  world.switches.installNext = 'ok';
  await waitState(world, 'not-installed');
};

/** Brings a «not installed» environment back to «installed» with an install on the fake machine; one that is installed stays so. */
export const toInstalled = async (world: World): Promise<void> => {
  if ((await statusOf(world)).state === 'installed') {
    return;
  }
  world.switches.installNext = 'ok';
  await startInstall(world);
  await waitState(world, 'installed');
};

/** From «not installed», starts an install whose packages step does `next`, and answers the status once it reads `state`. */
const installTo = async (
  world: World,
  next: Switches['installNext'],
  state: string,
): Promise<unknown> => {
  await toNotInstalled(world);
  world.switches.installNext = next;
  await startInstall(world);
  // the answer is the run at its packages step: the status of a run just claimed reads an earlier step
  await waitState(world, state, state === 'installing' ? 'packages' : undefined);
  return statusOf(world);
};

/** The presets of this file (spread into `PRESETS`). */
export const ENVIRONMENT_PRESETS: Readonly<Record<string, Preset>> = {
  'environment/not-installed': {
    about:
      'the engine environment is not installed (the first-run wizard); the SPA’s install runs the fake machine and ends installed; stops the engine first; answers `environment.status`',
    run: async (world) => {
      await toNotInstalled(world);
      return statusOf(world);
    },
  },
  'environment/installing': {
    about:
      'an install is running and stays at its packages step until it is cancelled (the SPA’s «Скасувати»); stops the engine first; answers `environment.status`',
    run: (world) => installTo(world, 'hold', 'installing'),
  },
  'environment/failed': {
    about: `the last install died at its packages step: the environment reads failed with the reason and its way out; \`?kind=\` names the cause (${INSTALL_FAILURE_KINDS.join(', ')}; default other); the SPA’s next install runs through; stops the engine first; answers \`environment.status\``,
    run: (world, query) => {
      const kind = query.get('kind') ?? 'other';
      const known = INSTALL_FAILURE_KINDS.find((one) => one === kind);
      if (known === undefined) {
        throw new Error(`?kind= must be one of ${INSTALL_FAILURE_KINDS.join(', ')}`);
      }
      world.switches.installFailure = known;
      return installTo(world, 'fail', 'failed');
    },
  },
};
