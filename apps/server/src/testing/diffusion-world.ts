/**
 * The world of the «Дифузія» API tests: a studio over one temp folder (a model root, the data dir), the five made-up
 * catalog models of the test world (`world/diffusion-entries.ts`: tiny real files, the shipped Z-Image graph), a fake Hugging Face
 * with their cards, a fake model host that serves the files, the fake ComfyUI, and a GPU and a RAM the test sets. The user's
 * model folders and the network are never touched.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { makeAdapterRegistry } from '@onart/core';
import { makeModelFiles } from '@onart/infra';
import { stubAdapter } from '@onart/stub';

import { makeMissingFiles } from '../missing-files.ts';
import { startFakeHf } from './fake-hf.ts';
import { phoneClient } from './phone-client.ts';
import {
  closing,
  downloaderOver,
  engineSetup,
  eventsOf,
  sandboxThread,
  worldHolder,
} from './studio-world.ts';
import { diffusionCardRepos, diffusionEntries } from './world/diffusion-entries.ts';
import { initialSwitches, makeFetches, startModelHost } from './world/fake-network.ts';
import { qwenImage21Adapter } from './qwen-adapter.ts';

import type { FakeComfyEngine } from './fake-comfy-engine.ts';
import type { FakeHf, FakeRepo } from './fake-hf.ts';
import type { DiffusionEntries } from './world/diffusion-entries.ts';
import type { Switches } from './world/fake-network.ts';
import type { Blob } from './world/model-files.ts';
import type { StudioApp } from '../create-app.ts';
import type { Client } from './studio-world.ts';
import type { ModelDownloadEvent, StudioEvent } from '@onart/contracts';
import type { AdapterRegistry, MissingFiles, ModelRoot } from '@onart/core';

/** What a test varies about the studio. */
export interface CatalogOptions {
  /** The GPU's total memory in MiB; none by default. A test changes it later through {@link Catalog.gpu}. */
  gpuMb?: number | null;
  /** The PC's RAM in MiB; 64 GB by default. */
  ramMb?: number | null;
  /** Replaces the submit guard (`async () => []` lets a model submit with its files not on disk). */
  missingFiles?: MissingFiles;
  /** The smallest a file of a Hugging Face repo is to count as a model (a gigabyte by default): a test lists files it can serve whole. */
  minModelBytes?: number;
  /** How long a deleted model's files stay in the holding folder before they go for good; the real window by default. */
  deletionWindowMs?: number;
}

const holder = worldHolder({ prefix: 'diffusion-world' });

/** Registers the hooks that make and remove the temp folder and stop the studios and fakes; call once per test file. */
export const useDiffusionWorld = (): void => {
  holder.use();
};

/** The tailnet name a phone reaches the studio by in these tests (an extra allowed Host). */
const PHONE_HOST = 'phone.tailnet.ts.net';

/** A running studio over the made-up catalog and everything a test sets or reads on it. */
export interface Catalog {
  readonly client: Client;
  /** A client that reaches the studio with a phone's `Host` (allowed for reading only). */
  readonly phone: ReturnType<typeof phoneClient>;
  readonly app: StudioApp;
  readonly port: number;
  readonly hf: FakeHf;
  readonly switches: Switches;
  readonly entries: DiffusionEntries;
  readonly blobs: ReadonlyMap<string, Blob>;
  /** The fake ComfyUI: the graph of every job it ran. */
  readonly engine: () => FakeComfyEngine;
  /** The model root files land in. */
  readonly root: string;
  readonly dataDir: string;
  /** The GPU's total memory the studio reads now (`null`: no reading). */
  gpu: { totalMb: number | null };
  /** The PC's RAM the studio reads now. */
  ram: { totalMb: number | null };
  /** Puts a known model file in the model root. */
  put(name: string): string;
  /** Adds repos to the fake Hugging Face (replacing one of the same id); the downloader serves their files whole. */
  add(repos: readonly FakeRepo[]): void;
  /** Every `models.download` event so far. */
  downloads(): ModelDownloadEvent[];
  /** Every event of the type so far. */
  events(type: StudioEvent['type']): StudioEvent[];
  readonly project: { id: `prj_${string}` };
  readonly thread: { id: `thr_${string}` };
}

/** The fake Hugging Face (the model cards), the model host and the two `fetch`es the studio gets. */
const startFakes = async (blobs: Map<string, Blob>) => {
  const cards = await diffusionCardRepos();
  const kit = holder.get();
  const hf = kit.keep(await startFakeHf({ repos: cards, lists: {} }));
  const switches = initialSwitches(0);
  const host = await startModelHost(blobs, switches);
  kit.keep(closing(host.server));
  const repoFiles = new Map(cards.map((repo) => [repo.id, repo.files] as const));
  const add = (repos: readonly FakeRepo[]): void => {
    hf.add(repos);
    for (const repo of repos) {
      repoFiles.set(repo.id, repo.files);
    }
  };
  return { hf, switches, add, ...makeFetches(hf, switches, repoFiles, () => host.port) };
};

/** The GPU and the RAM the studio reads, as probes over the numbers a test changes. */
const probesOf = (gpu: { totalMb: number | null }, ram: { totalMb: number | null }) => ({
  gpu: {
    read: () =>
      Promise.resolve(
        gpu.totalMb === null
          ? null
          : { name: 'Test GPU', totalMb: gpu.totalMb, freeMb: gpu.totalMb - 1000, foreign: [] },
      ),
  },
  memory: {
    read: () => (ram.totalMb === null ? null : { totalMb: ram.totalMb, freeMb: ram.totalMb / 2 }),
  },
});

/** The submit guard over the same model root the downloads fill. */
const guardOver = (roots: readonly ModelRoot[], adapters: AdapterRegistry): MissingFiles =>
  makeMissingFiles({
    locate: (dir, folder, name) => makeModelFiles().locate(dir, folder, name),
    roots: () => roots,
    manifestOf: (model) => adapters.get(model)?.manifest,
  });

/** The hub's overrides: the fake's `fetch`, the model root and the pictures, a short retry, and the floor of a model file a test sets. */
const hubOf = (
  { minModelBytes }: CatalogOptions,
  parts: {
    fetch: typeof fetch;
    roots: readonly ModelRoot[];
    entryThumb: DiffusionEntries['thumb'];
  },
) => ({ ...parts, retryMs: 50, ...(minModelBytes === undefined ? {} : { minModelBytes }) });

/** The window a delete keeps its files in before they go for good, when a test shortens it. */
const deletionOf = ({ deletionWindowMs }: CatalogOptions) =>
  deletionWindowMs === undefined ? {} : { deletion: { windowMs: deletionWindowMs } };

/** Starts the studio over a registry of Qwen, the stub and the five made-up models. */
export const startCatalog = async (options: CatalogOptions = {}): Promise<Catalog> => {
  const kit = holder.get();
  const base = kit.base();
  const blobs = new Map<string, Blob>();
  const entries = diffusionEntries(blobs);
  const { hf, switches, add, hubFetch, downloadFetch } = await startFakes(blobs);
  const root = join(base, 'models');
  const roots = [{ path: root, readOnly: false }];
  const gpu = { totalMb: options.gpuMb ?? null };
  const ram = { totalMb: options.ramMb === undefined ? 65_536 : options.ramMb };
  const adapters = makeAdapterRegistry([qwenImage21Adapter, stubAdapter, ...entries.adapters]);
  const dataDir = join(base, 'data');
  const fakeEngine: { engine?: FakeComfyEngine } = {};
  mkdirSync(root, { recursive: true });
  const { app, studio, client } = await kit.start({
    dataDir,
    modelsHome: join(base, 'home', 'models'),
    options: {
      engines: engineSetup({
        onFake: (engine) => {
          fakeEngine.engine = engine;
        },
      }),
      ...probesOf(gpu, ram),
      adapters,
      missingFiles: options.missingFiles ?? guardOver(roots, adapters),
      models: {
        roots,
        postprocess: [],
        downloader: downloaderOver(downloadFetch),
      },
      hub: hubOf(options, { fetch: hubFetch, roots, entryThumb: entries.thumb }),
      ...deletionOf(options),
    },
  });
  await client.settings.set({ network: { allowedHosts: [PHONE_HOST] } });
  const { project, thread } = await sandboxThread(client, 'catalog');
  return {
    client,
    phone: phoneClient(studio.port, PHONE_HOST),
    app,
    port: studio.port,
    hf,
    switches,
    entries,
    blobs,
    engine: () => {
      if (fakeEngine.engine === undefined) {
        throw new Error('the fake engine was not built');
      }
      return fakeEngine.engine;
    },
    root,
    dataDir,
    gpu,
    ram,
    add,
    put: (name) => {
      const blob = blobs.get(name);
      if (blob === undefined) {
        throw new Error(`no known model file "${name}"`);
      }
      const file = join(root, blob.folder, blob.name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, blob.content);
      return file;
    },
    downloads: () =>
      eventsOf(studio, 'models.download').map(
        (event) => event.data as unknown as ModelDownloadEvent,
      ),
    events: (type) => eventsOf(studio, type),
    project,
    thread,
  };
};
