/**
 * A studio for the environment's API tests: started on port 0 with its own data dir and an engine home in a sandbox under the
 * temp dir. The installer runs for real over the fake machine and the fake archives of infra's tests: no git, uv, Python,
 * torch or network is ever used, and `engines/comfy` (the live engine) is never read for an install.
 */
import { CLIENT_HEADER, EnvironmentStatusSchema } from '@onart/contracts';
import { fakeFetch, makeFakeMachine, withFakeArchives } from '@onart/infra/testing';

import { loadConfig } from '../config.ts';
import { createApp } from '../create-app.ts';
import { defaultEngineSetup } from '../engines.ts';
import { runtimeLayout } from '../runtime-layout.ts';

import { noGpu } from './no-gpu.ts';
import { clientFor } from './studio-world.ts';

import type { RunningStudio, StudioApp } from '../create-app.ts';
import type { EngineSetupFactory } from '../engines.ts';
import type { HardwareDoor } from '../hardware.ts';
import type { LlmOverrides } from '../llm-runtime.ts';
import type { RuntimeLayout } from '../runtime-layout.ts';
import type { ApiContract, EnvironmentStatus, StudioEvent } from '@onart/contracts';
import type { BuildTrash } from '@onart/core';
import type { FakeMachineOptions, Sandbox } from '@onart/infra/testing';
import type { ContractRouterClient } from '@orpc/contract';

/** The typed client of a test studio. */
export type EnvironmentClient = ContractRouterClient<ApiContract>;

const GIB = 1024 ** 3;

/** The folders of one test: the studio's data dir, the installer's sandbox and the apps to stop afterwards. */
export interface EnvironmentTestState {
  readonly dataDir: string;
  readonly box: Sandbox;
  readonly apps: StudioApp[];
}

/** How a test studio differs from the default. */
export interface EnvironmentStudioOptions {
  machine?: FakeMachineOptions;
  /** The layout's mode: the repo's (default) or an installed app's. */
  mode?: 'dev' | 'packaged';
  /** Wraps the real engine setup, e.g. to make the engine look busy. */
  engines?: EngineSetupFactory;
  /** The PC the studio reads; absent, nothing is read. */
  hardware?: HardwareDoor;
  /** The llama-server runtime's doors: a build to print, so no exe runs. */
  llm?: LlmOverrides;
  /** The engine home when it is not the sandbox's `engine`: a name of the engines' root, so the disk section lists its builds. */
  home?: string;
  /** The studio follows the app's pin with no press (off by default, as in every test studio). */
  followEnginePin?: boolean;
  /** Where the builds the studio no longer needs go instead of the Recycle Bin: by default nowhere (each answers `kept`). */
  trash?: BuildTrash;
  /** What the download chain reaches besides the fake engine archives (a fake llama.cpp release); nothing by default. */
  fetch?: typeof fetch;
  /** The engines' root of the layout; the sandbox's root whatever the home by default. */
  enginesDir?: RuntimeLayout['enginesDir'];
}

/** What {@link startEnvironmentStudio} answers: the studio, its client, the fake machine and the statuses it published. */
export interface EnvironmentStudio {
  readonly app: StudioApp;
  readonly studio: RunningStudio;
  readonly client: EnvironmentClient;
  readonly machine: ReturnType<typeof makeFakeMachine>;
  /** Every environment status the event store holds, in order. */
  readonly published: () => EnvironmentStatus[];
}

/** A studio whose engine home is the sandbox's `engine` folder and whose installer talks to the fake machine. */
export const startEnvironmentStudio = async (
  { dataDir, box, apps }: EnvironmentTestState,
  options: EnvironmentStudioOptions = {},
): Promise<EnvironmentStudio> => {
  const machine = makeFakeMachine(options.machine);
  const base = runtimeLayout();
  const layout = {
    ...base,
    mode: options.mode ?? base.mode,
    engineHome: () => options.home ?? box.home,
    engineResources: box.resources,
    enginesDir: options.enginesDir ?? (() => box.root),
  };
  const app = createApp(await loadConfig({ dataDir, port: 0 }, layout), {
    gpu: noGpu,
    layout,
    engines: options.engines ?? defaultEngineSetup,
    hardware: options.hardware,
    llm: options.llm,
    followEnginePin: options.followEnginePin,
    installer: {
      run: machine.run,
      uvCacheDir: box.uvCache,
      userHome: box.userHome,
      freeSpace: () => 500 * GIB,
      processAlive: () => false,
      env: { Path: 'C:\\Windows' },
      trash: options.trash ?? (() => Promise.resolve('kept')),
    },
    // the installs' archives and zips come through the studio's download chain: the fake archives, and a test's own release
    models: {
      downloader: {
        fetch: withFakeArchives(options.fetch ?? fakeFetch()),
        maxAttempts: 1,
        retryBaseMs: 1,
      },
    },
  });
  apps.push(app);
  const studio = await app.start();
  const client: EnvironmentClient = clientFor(studio.url, { [CLIENT_HEADER]: 'test' });
  const published = (): EnvironmentStatus[] =>
    studio.events
      .readAfter(0)
      .flatMap((event: StudioEvent) =>
        event.type === 'environment.status' ? [EnvironmentStatusSchema.parse(event.data)] : [],
      );
  return { app, studio, client, machine, published };
};

/** The state word of the environment now. */
export const stateOf = async (client: EnvironmentClient): Promise<string> =>
  (await client.environment.status()).state;
