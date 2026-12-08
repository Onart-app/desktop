/**
 * The world: one studio over a data dir the caller names (on a port the caller names, or 0), with a fake Hugging Face, a
 * fake model host, the stub engine and the fake ComfyUI engine, and every folder inside the data dir. No GPU, no real
 * network. Nothing here reads the user's model folders (USERPROFILE is moved into the data dir before anything asks for
 * it), reaches the real network (every `fetch` is ours and refuses any other address) or touches the user's studio.
 * The scenes (`scenes.ts`) and the control server (`control.ts`) work on the `World` this builds.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CLIENT_HEADER } from '@onart/contracts';
import { makeAdapterRegistry } from '@onart/core';
import { makeFakeMaterialSource, makeMemoryUserPath } from '@onart/core/testing';
import { makeOsMemoryProbe } from '@onart/infra';
import { freeLocalPort } from '@onart/infra/testing';
import { stubAdapter } from '@onart/stub';

import { samplingOf, withRemote } from '../../adapters.ts';
import { loadConfig } from '../../config.ts';
import { createApp } from '../../create-app.ts';
import { runtimeLayout } from '../../runtime-layout.ts';
import { makeFakeMcpHost } from '../fake-mcp.ts';
import { routedFetch, startFakeCivitai } from '../fake-civitai.ts';
import { startFakeHf } from '../fake-hf.ts';
import { ggufRepos } from '../fake-hf-gguf.ts';
import { makeFakeLlamaHost } from '../fake-llama.ts';
import { WORLD_CIVITAI_KEY, withWorldCivitaiBases, worldCivitaiModels } from './civitai-repos.ts';
import { startWorldFal, startWorldOpenAiImages, startWorldOpenRouter } from './cloud-scene.ts';
import { diffusionCardRepos, diffusionEntries } from './diffusion-entries.ts';
import { worldInstaller } from './environment-presets.ts';
import { worldEngineResources, writeConfig, writeInstall } from './world-config.ts';
import { worldDownloader, worldLlamaEngine } from './llama-presets.ts';
import { gpuOf, worldEngineSetup } from './world-engines.ts';
import { initialSwitches, makeFetches, startModelHost } from './fake-network.ts';
import { makeWorldHelperWeb } from './helper-web.ts';
import { worldOwners } from './hub-owners.ts';
import { WORLD_HF_TOKEN, worldRepos } from './hub-repos.ts';
import { WORLD_MATERIAL_GLYPHS, WORLD_MATERIAL_ICONS } from './looks-presets.ts';
import { makeWorldUpdateFeed } from './update-presets.ts';
import type { WorldUpdateFeed } from './update-presets.ts';
import { templateCardRepos, worldTemplates } from './template-index.ts';
import {
  scaledManifest,
  scaledPostprocess,
  scaledSeed,
  scaledSeveralFiles,
  stubWithHub,
} from './model-files.ts';
import { makeWorldNetwork } from './world-network.ts';
import { worldStorage } from './world-storage.ts';
import { clientFor } from '../studio-world.ts';
import { qwenImage21Adapter } from '../qwen-adapter.ts';

import type { Manifest, TemplateEntry } from '@onart/contracts';
import type { FakeMaterialSource } from '@onart/core/testing';
import type { FakeFal, FakeOpenAiImages, FakeOpenRouter } from '@onart/infra/testing';
import type { RunningStudio, StudioApp } from '../../create-app.ts';
import type { Client } from '../studio-world.ts';
import type { FakeCivitai } from '../fake-civitai.ts';
import type { FakeHf } from '../fake-hf.ts';
import type { FakeLlamaHost } from '../fake-llama.ts';
import type { FakeMcpHost } from '../fake-mcp.ts';
import type { LlmOverrides } from '../../llm-runtime.ts';
import type { Server } from 'node:http';
import type { Ours } from './world-engines.ts';
import type { Switches } from './fake-network.ts';
import type { DiffusionEntries } from './diffusion-entries.ts';
import type { Blob } from './model-files.ts';
import type { WorldHelperWeb } from './helper-web.ts';
import type { WorldNetwork } from './world-network.ts';
import type { WorldTemplates } from './template-index.ts';

/** The repo root (this folder is `<repo>/apps/server/src/testing/world`). */
export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');

/** The value of the `x-onart-client` header the world's own client sends (an agent, not the SPA). */
const WORLD_CLIENT = 'world';

/** What `startWorld` needs. */
export interface WorldOptions {
  /** The data dir (made if absent); everything the world writes is inside it. */
  readonly dataDir: string;
  /** The SPA build served under `/app/`. */
  readonly webDist: string;
  /** The studio's port; 0 (the default) lets the OS pick one. The studio listens on 127.0.0.1 only. */
  readonly port?: number;
  /** Written to `config.json` as `ports.engine` (nothing listens there: the engines are fakes). */
  readonly enginePort?: number;
  readonly stubStepMs?: number;
  /** The grid the stub draws in (its `multipleOf`); absent: the manifest's own. */
  readonly stubGrid?: number;
  /** The no-GPU stub is not registered, as in an installed app: with no model files the studio then lists no model at all. */
  readonly noStub?: boolean;
  /** The entries the catalog of templates starts from; none by default (the made-up models stand alone). A scene of model files of his own seeds the families they are matched to. */
  readonly seed?: readonly TemplateEntry[];
  /** Called once `system.shutdown` has stopped the studio (the entry exits the process). */
  readonly onShutdown?: () => void;
}

/** A running world studio. */
export interface World {
  readonly dataDir: string;
  readonly modelsHome: string;
  readonly lorasDir: string;
  readonly studio: RunningStudio;
  readonly app: StudioApp;
  readonly client: Client;
  readonly hf: FakeHf;
  /** The fake fal behind the remote model (the `cloud` scene and its presets). */
  readonly fal: FakeFal;
  /** The fake OpenRouter behind the catalog models (the `cloud` scene stores its key). */
  readonly openrouter: FakeOpenRouter;
  /** The fake service on the OpenAI images wire behind OpenAI's, Together's and Recraft's models (the `cloud` scene stores their keys). */
  readonly openaiImages: FakeOpenAiImages;
  /** The fake llama-server machine the studio's own LLM runs on (a launcher that spawns nothing). */
  readonly llama: FakeLlamaHost;
  /**
   * The fake machine the studio's MCP server runs on: a launcher that spawns nothing, a probe and a process table that
   * agree. `info.add(facts, port)` makes a foreign program hold a port, so the switch reads `failed` / `port-busy`.
   */
  readonly mcp: FakeMcpHost;
  /** The engines that hold parts (the stub and the fake ComfyUI), for a preset that makes the engine hold a part no model names. */
  readonly ours: Ours;
  readonly switches: Switches;
  /**
   * The network the world's PC is on (`network/*` presets): a probe, the record of known networks, and a network door that only
   * records open and shut. The watch looks only when a preset lets it.
   */
  readonly network: WorldNetwork;
  /** The fake templates index and Hugging Face behind the catalog of templates (`diffusion/templates`). */
  readonly templates: WorldTemplates;
  /** The fake OpenModelDB behind the helper catalog: off until `helpers/openmodeldb`. */
  readonly helperWeb: WorldHelperWeb;
  /** The fake Google behind the workspace look's Material icons; `looks/offline` cuts it. */
  readonly material: FakeMaterialSource;
  /** The fake release repository behind «Оновлення»; the `update/*` presets set what it answers. */
  readonly update: WorldUpdateFeed;
  /** The scaled Qwen manifest the registry and the file listing use. */
  readonly manifest: Manifest;
  /** Every model file the host serves, by file name: a scene that pins a family's files to small ones adds them here. */
  readonly blobs: Map<string, Blob>;
  /** The repo → path → bytes of the fake Hugging Face: a scene that adds a repo puts its files here, so the downloader serves them. */
  readonly repoFiles: Map<string, Record<string, Buffer>>;
  /** Writes (or removes) a known model file in the models folder. */
  setModelFile(name: string, present: boolean): void;
  /** Ages the hub's cached lists and repos on disk, so the next call refreshes them. */
  expireHubCache(): void;
  /** Stops the studio and both fake hosts; idempotent. */
  stop(): Promise<void>;
}

/** Sets `at` of every cache file under `lists/` and `repos/` to 0 (the Unix epoch): the next call refreshes. */
const expireCache = (dir: string): void => {
  for (const folder of ['lists', 'repos']) {
    const base = join(dir, folder);
    const names = existsSync(base) ? readdirSync(base) : [];
    for (const name of names.filter((one) => one.endsWith('.json'))) {
      const file = join(base, name);
      const json = JSON.parse(readFileSync(file, 'utf8')) as { at?: number };
      json.at = 0;
      writeFileSync(file, JSON.stringify(json));
    }
  }
};

/** The fake hosts and the files they serve, built before the studio exists. */
interface Fakes {
  readonly blobs: Map<string, Blob>;
  readonly manifest: Manifest;
  readonly postprocess: ReturnType<typeof scaledPostprocess>;
  /** The made-up models of the «Дифузія» catalog: their adapters and thumbnails; their files are in `blobs`. */
  readonly diffusion: DiffusionEntries;
  readonly hf: FakeHf;
  /** The fake Civitai behind the «LoRA» catalog's Civitai rows; its key is {@link WORLD_CIVITAI_KEY}. */
  readonly civitai: FakeCivitai;
  /** The fake fal behind the remote model: its key is {@link WORLD_FAL_KEY}, its answers follow `switches.falBehavior`. */
  readonly fal: FakeFal;
  /** The fake OpenRouter behind the catalog models: its key is {@link WORLD_OPENROUTER_KEY}. */
  readonly openrouter: FakeOpenRouter;
  /** The fake service on the OpenAI images wire: it accepts the keys of OpenAI, Together and Recraft ({@link WORLD_IMAGES_KEYS}). */
  readonly openaiImages: FakeOpenAiImages;
  readonly repoFiles: Map<string, Record<string, Buffer>>;
  readonly modelHost: { server: Server; port: number };
  readonly hubFetch: typeof fetch;
  readonly downloadFetch: typeof fetch;
  /** The fake llama-server machine and the one port it listens on. */
  readonly llama: FakeLlamaHost;
  readonly llamaPort: number;
  /** The fake MCP server machine. */
  readonly mcp: FakeMcpHost;
  /** What the card reads of ours: the engines that hold parts, set when the engines are made. */
  readonly ours: Ours;
  /** The network the world's PC is on, with the door that only records. */
  readonly network: WorldNetwork;
  /** The fake templates index and Hugging Face behind the catalog of templates. */
  readonly templates: WorldTemplates;
  /** The fake OpenModelDB behind the helper catalog: off until `helpers/openmodeldb`. */
  readonly helperWeb: WorldHelperWeb;
  /** The fake Google behind the workspace look's Material icons. */
  readonly material: FakeMaterialSource;
  /** The fake release repository behind «Оновлення». */
  readonly update: WorldUpdateFeed;
}

const startFakes = async (
  switches: Switches,
  dataDir: string,
  seed: readonly TemplateEntry[],
): Promise<Fakes> => {
  const blobs = new Map<string, Blob>();
  const manifest = scaledManifest(blobs);
  const postprocess = scaledPostprocess(blobs);
  scaledSeveralFiles(blobs);
  const diffusion = diffusionEntries(blobs);
  const lora = await worldRepos();
  // the GGUF repos of the «LLM» section and the cards of the «Дифузія» catalog sit in the same fake Hugging Face (and, so a
  // download can be held, the same file table)
  const repos = {
    ...lora,
    repos: [
      ...lora.repos,
      ...ggufRepos(),
      ...(await diffusionCardRepos()),
      ...(await templateCardRepos()),
    ],
    owners: await worldOwners(),
  };
  const hf = await startFakeHf({ ...repos, token: WORLD_HF_TOKEN });
  const repoFiles = new Map(repos.repos.map((repo) => [repo.id, repo.files] as const));
  const modelHost = await startModelHost(blobs, switches);
  const civitai = await startFakeCivitai({
    models: await worldCivitaiModels(),
    key: WORLD_CIVITAI_KEY,
  });
  const fetches = makeFetches(hf, switches, repoFiles, () => modelHost.port);
  // Civitai's two hosts go to its fake (its pictures and its pinned downloads), every other address to the world's Hugging Face and hosts
  const hubFetch = routedFetch(civitai, fetches.hubFetch);
  const downloadFetch = routedFetch(civitai, fetches.downloadFetch);
  const llama = makeFakeLlamaHost();
  const llamaPort = await freeLocalPort();
  const mcp = makeFakeMcpHost();
  return {
    blobs,
    manifest,
    postprocess,
    diffusion,
    hf,
    civitai,
    fal: await startWorldFal(switches),
    openrouter: await startWorldOpenRouter(),
    openaiImages: await startWorldOpenAiImages(switches),
    repoFiles,
    modelHost,
    hubFetch,
    downloadFetch,
    llama,
    llamaPort,
    mcp,
    ours: { engines: [] },
    network: makeWorldNetwork(dataDir),
    templates: worldTemplates(dataDir, seed),
    helperWeb: await makeWorldHelperWeb(),
    material: makeFakeMaterialSource(WORLD_MATERIAL_ICONS, WORLD_MATERIAL_GLYPHS),
    update: makeWorldUpdateFeed(runtimeLayout().version),
  };
};

/** The folders of a world inside its data dir. */
interface Folders {
  readonly dataDir: string;
  readonly modelsHome: string;
  readonly lorasDir: string;
}

/**
 * Makes the data dir and its folders and moves USERPROFILE and HOME into it, so Comfy Desktop's two model folders (read
 * through `os.homedir()`) are empty folders of ours, never the user's.
 */
const isolate = (options: WorldOptions): Folders => {
  const dataDir = resolve(options.dataDir);
  const home = join(dataDir, 'home');
  mkdirSync(home, { recursive: true });
  process.env.USERPROFILE = home;
  process.env.HOME = home;
  const modelsHome = join(dataDir, 'models');
  const lorasDir = join(modelsHome, 'loras');
  mkdirSync(lorasDir, { recursive: true });
  return { dataDir, modelsHome, lorasDir };
};

/** The LLM runtime's doors: the fake launcher, probe and process table, one port off every range, a stub `llama-server.exe`. */
const llmOverrides = (dataDir: string, fakes: Fakes, switches: Switches): LlmOverrides => ({
  launcher: fakes.llama.launcher,
  probe: fakes.llama.probe,
  logs: fakes.llama.logs,
  info: fakes.llama.info,
  opener: { open: () => Promise.resolve() },
  // the stub file, the engines folder an update builds in, the pin and the fake zips: `llama-presets.ts`
  ...worldLlamaEngine(dataDir, switches),
  ports: [fakes.llamaPort],
});

/** The world's models: Qwen and the stub (scaled), the made-up catalog models, then fal's (listed only while its key is stored). */
const worldAdapters = (options: WorldOptions, { manifest, diffusion }: Fakes) =>
  withRemote(
    makeAdapterRegistry(
      [
        ...[qwenImage21Adapter, ...(options.noStub === true ? [] : [stubAdapter])].map((adapter) =>
          adapter.manifest.id === manifest.id
            ? { ...adapter, manifest }
            : { ...adapter, manifest: withWorldCivitaiBases(stubWithHub(options.stubGrid)) },
        ),
        ...diffusion.adapters,
      ],
      samplingOf,
    ),
  );

/** What `createApp` is given of the update: the feed and the two fakes that stand for the installer's download and the copies. */
const updateDoors = (update: WorldUpdateFeed) => ({
  feed: update,
  installers: update.installers,
  copies: update.copies,
});

/** The studio over the fakes: no GPU unless a preset gives one, the scaled manifests, the fake hosts' `fetch`es, no Explorer. */
const createWorldApp = async (
  options: WorldOptions,
  folders: Folders,
  fakes: Fakes,
  switches: Switches,
): Promise<StudioApp> => {
  const { network } = fakes;
  const adapters = worldAdapters(options, fakes);
  const memory = makeOsMemoryProbe();
  const config = await loadConfig({ dataDir: folders.dataDir, port: options.port ?? 0 });
  return createApp(
    { ...config, modelsHome: folders.modelsHome },
    {
      engines: worldEngineSetup(switches, fakes.ours, {
        fal: { baseUrl: fakes.fal.baseUrl },
        openrouter: { baseUrl: fakes.openrouter.baseUrl },
        openaiImages: { baseUrl: fakes.openaiImages.baseUrl },
      }),
      gpu: { read: () => gpuOf(switches, fakes.ours, fakes.llama) },
      // a `hardware/*` preset moves the PC; its refresh then reads at once, not within the ten seconds of the last read
      hardware: {
        probe: { read: () => Promise.resolve(switches.hardware ?? null) },
        refreshWindowMs: 0,
      },
      memory: {
        read: () =>
          switches.ramTotalMb === undefined
            ? memory.read()
            : { totalMb: switches.ramTotalMb, freeMb: Math.floor(switches.ramTotalMb / 2) },
      },
      adapters,
      // the catalog of templates reads a fake PyPI and Hugging Face, and only after a preset published the index
      templates: fakes.templates.door,
      webDist: resolve(options.webDist),
      ...(options.onShutdown === undefined ? {} : { onShutdown: options.onShutdown }),
      // the real submit guard stays (it reads the models folder above); the openers never start Explorer
      loras: {
        folders: [folders.lorasDir],
        dropFolder: folders.lorasDir,
        opener: { open: () => Promise.resolve() },
      },
      revealer: { reveal: () => Promise.resolve() },
      models: {
        // every registered model but the stub, which has no files: the catalog's entries join the made-up ones once refreshed
        without: [stubAdapter.manifest.id],
        postprocess: fakes.postprocess,
        // the engine's archives come through the chain too: the fake ones are served beside the world's network
        downloader: worldDownloader(switches, fakes.downloadFetch),
        opener: { open: () => Promise.resolve() },
      },
      // OpenModelDB and GitHub are never reached: the helper catalog lists its seed, offline (until `helpers/openmodeldb`), by the world's own files' sizes and hashes,
      // so each stand-in is its default's row and never a second one
      helpers: {
        web: { fetch: fakes.helperWeb.fetch },
        seed: scaledSeed(fakes.blobs),
      },
      // a failed refresh is retried after 1.5 s (the real pause is a minute), so the states can be flipped back by hand
      hub: {
        fetch: fakes.hubFetch,
        civitai: { fetch: fakes.civitai.fetch },
        retryMs: 1500,
        entryThumb: fakes.diffusion.thumb,
        minModelBytes: 1000, // the made-up repos' files are small: a kilobyte counts as a model
      },
      // the studio's own llama-server runs on a fake machine in every world: nothing is spawned, no model is read
      llm: llmOverrides(folders.dataDir, fakes, switches),
      // the MCP server runs on a fake machine too: the switch is real, nothing is spawned or bound
      // and the `onart` command registers on a PATH held in memory, its launchers in the world's own folder: the real PATH is never touched
      layout: {
        ...runtimeLayout(),
        commandDir: join(folders.dataDir, 'cmd'),
        engineResources: worldEngineResources(folders.dataDir),
      },
      mcp: {
        launcher: fakes.mcp.launcher,
        probe: fakes.mcp.probe,
        info: fakes.mcp.info,
        userPath: makeMemoryUserPath('C:\\Tools'),
      },
      // an engine install runs on the installer's fake machine: no git, uv or Python is started
      installer: worldInstaller(folders.dataDir, switches),
      // access from other devices is judged by the network the PC is on, and its door only records: no address is ever bound
      network: network.guard,
      httpsDoor: network.door,
      // Google is never reached: the Material icons are a fake list that `looks/offline` can cut
      material: fakes.material,
      storage: worldStorage(),
      // GitHub is never reached: the release repository is a fake the `update/*` presets steer
      update: updateDoors(fakes.update),
    },
  );
};

/** Writes (or removes) a known model file in the models folder. */
const setModelFile = (
  modelsHome: string,
  blobs: ReadonlyMap<string, Blob>,
  name: string,
  present: boolean,
): void => {
  const blob = blobs.get(name);
  if (blob === undefined) {
    throw new Error(`no known model file "${name}"`);
  }
  const file = join(modelsHome, blob.folder, blob.name);
  if (present) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, blob.content);
  } else {
    rmSync(file, { force: true });
  }
};

/** Closes the model host and waits for its connections to go. */
const closeServer = async (server: Server): Promise<void> => {
  server.closeAllConnections();
  await new Promise<void>((done) => {
    server.close(() => {
      done();
    });
  });
};

/**
 * Starts the world's studio. Order matters: USERPROFILE moves into the data dir first (see {@link isolate}). This
 * changes the process's environment: a test that starts a world in its own process restores `USERPROFILE` and `HOME`
 * (`vi.stubEnv`).
 */
export const startWorld = async (options: WorldOptions): Promise<World> => {
  const folders = isolate(options);
  writeConfig(folders.dataDir, await writeInstall(folders.dataDir), options);
  const switches = initialSwitches(options.stubStepMs ?? 0);
  const fakes = await startFakes(switches, folders.dataDir, options.seed ?? []);
  const app = await createWorldApp(options, folders, fakes, switches);
  const studio = await app.start();
  const client: Client = clientFor(studio.url, { [CLIENT_HEADER]: WORLD_CLIENT });
  let stopped: Promise<void> | undefined;
  return {
    ...folders,
    studio,
    app,
    client,
    hf: fakes.hf,
    fal: fakes.fal,
    openrouter: fakes.openrouter,
    openaiImages: fakes.openaiImages,
    llama: fakes.llama,
    mcp: fakes.mcp,
    ours: fakes.ours,
    switches,
    network: fakes.network,
    templates: fakes.templates,
    helperWeb: fakes.helperWeb,
    material: fakes.material,
    update: fakes.update,
    manifest: fakes.manifest,
    blobs: fakes.blobs,
    repoFiles: fakes.repoFiles,
    setModelFile: (name, present) => {
      setModelFile(folders.modelsHome, fakes.blobs, name, present);
    },
    expireHubCache: () => {
      expireCache(join(folders.dataDir, 'cache', 'hub'));
      expireCache(join(folders.dataDir, 'cache', 'hub', 'llm'));
      expireCache(join(folders.dataDir, 'cache', 'hub', 'diffusion'));
    },
    stop: () => {
      stopped ??= (async () => {
        await app.stop();
        await fakes.llama.close();
        await fakes.hf.stop();
        await fakes.civitai.stop();
        await fakes.fal.close();
        await fakes.openrouter.close();
        await fakes.openaiImages.close();
        await closeServer(fakes.modelHost.server);
      })();
      return stopped;
    },
  };
};
