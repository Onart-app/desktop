/**
 * The start-up harness every API world (`agent`, `diffusion`, `hub`, `llm`, `model`, `projects`) is built on: one temp folder
 * per test (or per file), the studios and fakes a test started and their stop, a studio on port 0 with its typed client, and the pieces
 * of `createApp` options the worlds share (the fake ComfyUI and stub engines, the model downloader, the hub's doors). A world
 * adds only what it varies.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  RPC_PREFIX,
  rpcLinkFetch,
  SIDE_HEADER,
  SPA_CLIENT_NAME,
} from '@onart/contracts';
import { makeEngineRegistry, SANDBOX_SLUG } from '@onart/core';
import { makeFakeMaterialSource } from '@onart/core/testing';
import { makeStubEngine } from '@onart/infra';
import { writeFakeEngineHome } from '@onart/infra/testing';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';

import { loadConfig } from '../config.ts';
import { createApp } from '../create-app.ts';
import { runtimeLayout } from '../runtime-layout.ts';
import { makeFakeComfyEngine } from './fake-comfy-engine.ts';
import { WORLD_MATERIAL_GLYPHS, WORLD_MATERIAL_ICONS } from './world/looks-presets.ts';

import type { FakeComfyEngine } from './fake-comfy-engine.ts';
import type { FakeHf } from './fake-hf.ts';
import type { EngineSetupFactory } from '../engines.ts';
import type { RunningStudio, StudioApp, StudioAppOptions } from '../create-app.ts';
import type { LoraHubOverrides } from '../lora-hub.ts';
import type { RuntimeLayout } from '../runtime-layout.ts';
import type { ApiContract, StudioEvent } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';
import type { Server } from 'node:http';

/** The stub engine's options. */
type StubOptions = Parameters<typeof makeStubEngine>[0];

/** The typed client of a test studio. */
export type Client = ContractRouterClient<ApiContract>;

/** Where each client of a test was made, so `onSide` can speak from the same place as another side. */
const made = new WeakMap<object, { url: string; headers: Record<string, string> }>();

/** A typed client of the studio at `url`, speaking as the user's SPA (`web`) unless `headers` say otherwise. */
export const clientFor = (url: string, headers: Record<string, string> = {}): Client => {
  const client: Client = createORPCClient(
    new RPCLink({
      url: `${url}${RPC_PREFIX}`,
      fetch: rpcLinkFetch,
      headers: { [CLIENT_HEADER]: SPA_CLIENT_NAME, ...headers },
    }),
  );
  made.set(client, { url, headers });
  return client;
};

/**
 * The same client as a window on `side`: `jobs.list`, `queue.status` and the stream answer that side's work in full and
 * the other's as one row. A client made by `clientFor` only.
 */
export const onSide = (client: Client, side: 'normal' | 'session'): Client => {
  const origin = made.get(client);
  if (origin === undefined) {
    throw new Error('onSide: the client was not made by clientFor');
  }
  return clientFor(origin.url, { ...origin.headers, [SIDE_HEADER]: side });
};

/** Every event of this type the studio's store holds, in order. */
export const eventsOf = (studio: RunningStudio, type: StudioEvent['type']): StudioEvent[] =>
  studio.events.readAfter(0).filter((event) => event.type === type);

/** What a world stops after its test: a fake Hugging Face, a fake machine, a fake host. */
export interface Stoppable {
  readonly stop: () => Promise<void>;
}

/** A studio a world started, with its typed client. */
export interface StartedStudio {
  readonly app: StudioApp;
  readonly studio: RunningStudio;
  readonly client: Client;
}

/** The studio a world starts: where its data lives, its own models home (none: the config's), and the `createApp` doors. */
export interface StudioSetup {
  readonly dataDir: string;
  readonly modelsHome?: string | undefined;
  readonly options: StudioAppOptions;
}

/** What a world's {@link worldHolder} gives it: the current test's folder, its studios and its fakes. */
export interface StudioKit {
  /** The current test's own temp folder. */
  readonly base: () => string;
  /** Remembers `fake`, stops it after the test (after the studios) and answers it. */
  readonly keep: <T extends Stoppable>(fake: T) => T;
  /** Builds a studio over the setup, starts it, and stops it after the test. */
  readonly start: (setup: StudioSetup) => Promise<StartedStudio>;
  /** Stops every studio started so far (a restart on the same data dir follows). */
  readonly stopStudios: () => Promise<void>;
}

/** Where a kit makes its test folder and how it is named. */
export interface StudioKitOptions {
  /** The folder's name prefix (`<prefix>-XXXXXX`). */
  readonly prefix: string;
  /** The parent folder (default the OS temp dir); made when missing. */
  readonly parent?: string;
}

/**
 * How long a kit's folder, studios and fakes live: `test` (the default) one test; `file` the whole file, made in a `beforeAll`
 * and shared by its tests, so a long scene is built once and each test that reads it stays short.
 */
export type KitScope = 'test' | 'file';

/**
 * The repo's layout with the studio's own engine folders `engines` (outside its data dir, as the packaged app keeps them: a data
 * folder never holds the engine's), the home left as a finished install leaves it (once: a test that removed its install keeps it
 * removed over a restart). The environment reads that install, never the state of the repo's own engine folder on the machine the
 * tests run on.
 */
const ownLayout = async (engines: string): Promise<RuntimeLayout> => {
  const home = join(engines, 'comfy');
  if (!existsSync(home)) {
    await writeFakeEngineHome(home);
  }
  return { ...runtimeLayout(), engineHome: () => home, enginesDir: () => engines };
};

/**
 * Registers the hooks of one test file (through {@link worldHolder}): before each test (once, for scope `file`) a fresh temp
 * folder, after it every studio and fake stopped and the folder removed. Call once per file, at the top.
 */
const useStudioKit = (
  { prefix, parent = tmpdir() }: StudioKitOptions,
  scope: KitScope,
): StudioKit => {
  let base = '';
  const apps: StudioApp[] = [];
  const fakes: Stoppable[] = [];
  /** The engine folders of each data dir a studio started on, made once a data dir and removed with the test's folder. */
  const engineFolders = new Map<string, string>();
  const enginesOf = (dataDir: string): string => {
    const made = engineFolders.get(dataDir) ?? mkdtempSync(join(parent, `${prefix}-engines-`));
    engineFolders.set(dataDir, made);
    return made;
  };
  const stopStudios = async (): Promise<void> => {
    await Promise.all(apps.splice(0).map((app) => app.stop()));
  };
  const [before, after] = scope === 'test' ? [beforeEach, afterEach] : [beforeAll, afterAll];
  before(() => {
    mkdirSync(parent, { recursive: true });
    base = mkdtempSync(join(parent, `${prefix}-`));
  });
  after(async () => {
    await stopStudios();
    await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
    for (const folder of [base, ...engineFolders.values()]) {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    }
    engineFolders.clear();
  });
  return {
    base: () => base,
    keep: (fake) => {
      fakes.push(fake);
      return fake;
    },
    start: async ({ dataDir, modelsHome, options }) => {
      const layout = options.layout ?? (await ownLayout(enginesOf(dataDir)));
      const config = await loadConfig({ dataDir, port: 0 }, layout);
      const app = createApp(modelsHome === undefined ? config : { ...config, modelsHome }, {
        // Google's icon list is never asked for real: a fake lists a few icons unless the world brings its own
        material: makeFakeMaterialSource(WORLD_MATERIAL_ICONS, WORLD_MATERIAL_GLYPHS),
        ...options,
        layout,
      });
      apps.push(app);
      const studio = await app.start();
      return { app, studio, client: clientFor(studio.url) };
    },
    stopStudios,
  };
};

/**
 * A world module's slot for its kit: `use(scope)` (called once per test file from the world's `useXWorld()`) registers the
 * hooks, `get()` is the kit the world's helpers read, and refuses a call made before `use()`.
 */
export const worldHolder = (options: StudioKitOptions) => {
  let kit: StudioKit | undefined;
  return {
    use: (scope: KitScope = 'test'): StudioKit => (kit = useStudioKit(options, scope)),
    get: (): StudioKit => {
      if (kit === undefined) {
        throw new Error(`call the ${options.prefix} world's hook function first`);
      }
      return kit;
    },
  };
};

/** A {@link Stoppable} that closes a test HTTP server, dropping its open connections. */
export const closing = (server: Server): Stoppable => ({
  stop: () => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  },
});

/**
 * The engines of a studio under test: the fake `comfy` engine and the stub, neither of which uses the GPU. `stepMs` slows
 * the stub; `stubFail` picks a failure it plays; `onFake` hands the fake ComfyUI to a test that reads the graphs it ran.
 */
export const engineSetup =
  (
    options: {
      stepMs?: number | undefined;
      stubFail?: StubOptions['fail'];
      /** The stub's hold after each sampler step (`StubEngineOptions.afterStep`): a test keeps a job `running` and lets it go. */
      afterStep?: StubOptions['afterStep'];
      onFake?: (engine: FakeComfyEngine) => void;
    } = {},
  ): EngineSetupFactory =>
  (context) => {
    const engineDir = join(context.dataDir, 'engine');
    const fake = makeFakeComfyEngine(engineDir);
    options.onFake?.(fake);
    return Promise.resolve({
      registry: makeEngineRegistry([
        { engine: fake, version: 'fake comfy', lock: 'lock.test', usesGpu: false },
        {
          engine: makeStubEngine({
            engineDir,
            ...(options.stepMs === undefined ? {} : { stepMs: options.stepMs }),
            ...(options.stubFail === undefined ? {} : { fail: options.stubFail }),
            ...(options.afterStep === undefined ? {} : { afterStep: options.afterStep }),
          }),
          version: 'stub 1',
          lock: 'stub.1',
          usesGpu: false,
        },
      ]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    });
  };

/** The default engines of a studio under test. */
export const fakeEngines: EngineSetupFactory = engineSetup();

/**
 * The model downloader of a studio under test: `fetch` in place of the network, one attempt, no waiting between attempts,
 * and a disk probe reporting `freeBytes` when a test sets it.
 */
export const downloaderOver = (fetchOver: typeof fetch, freeBytes?: number) => ({
  fetch: fetchOver,
  maxAttempts: 1,
  retryBaseMs: 1,
  ...(freeBytes === undefined
    ? {}
    : {
        disk: { usage: () => Promise.resolve({ freeBytes, totalBytes: freeBytes }) },
      }),
});

/**
 * The doors of a studio whose models, LoRAs and hubs all talk to one fake Hugging Face over one writable model `root`: the
 * LoRA folders, the model downloader and the hub's `fetch` and roots. `hub` replaces parts of the hub's overrides.
 */
export const hfDoors = (
  hf: FakeHf,
  root: string,
  options: { freeBytes?: number; hub?: LoraHubOverrides } = {},
) => {
  const roots = [{ path: root, readOnly: false }];
  return {
    loras: { folders: [join(root, 'loras')], dropFolder: join(root, 'drop') },
    models: {
      roots,
      manifests: [],
      postprocess: [],
      downloader: downloaderOver(hf.fetch, options.freeBytes),
    },
    // the filler tells the window of a change at most every throttleMs (2 s): a test waits for the fill, not for the throttle
    hub: { fetch: hf.fetch, roots, filler: { throttleMs: 0 }, ...options.hub },
  };
};

/** The sandbox project of a studio and a thread of it named `slug`. */
export const sandboxThread = async (client: Client, slug: string) => {
  const project = (await client.projects.list()).find((one) => one.slug === SANDBOX_SLUG);
  if (project === undefined) {
    throw new Error('no sandbox project');
  }
  return { project, thread: await client.threads.ensure({ projectId: project.id, slug }) };
};
