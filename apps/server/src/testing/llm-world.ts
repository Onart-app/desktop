import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { LlmServerStatusSchema } from '@onart/contracts';
import { freeLocalPort } from '@onart/infra/testing';

import { startFakeHf } from './fake-hf.ts';
import { ggufRepos, qwenProjectorBytes, qwenQ6Bytes } from './fake-hf-gguf.ts';
import { makeFakeLlamaHost } from './fake-llama.ts';
import { eventsOf, fakeEngines, hfDoors, worldHolder } from './studio-world.ts';

/** One call to the helper through the API; resolves with the written positive. */
export const correct = async (h: LlmHarness): Promise<string> =>
  (await h.client.prompt.correct({ positive: 'a fox', instruction: 'shorter' })).positive;

/** Where the helper's server stands now (`llm.server`). */
export const serverStatus = async (h: LlmHarness) =>
  LlmServerStatusSchema.parse(await h.client.llm.server());

import type { EngineSetupFactory } from '../engines.ts';
import type { FakeHf } from './fake-hf.ts';
import type { FakeLlamaHost } from './fake-llama.ts';
import type { RunningStudio, StudioApp, StudioAppOptions } from '../create-app.ts';
import type { LlmOverrides } from '../llm-runtime.ts';
import type { LoraHubOverrides } from '../lora-hub.ts';
import type { DeletionOverrides } from '../model-deletion.ts';
import type { Client, KitScope } from './studio-world.ts';
import type { StudioEvent } from '@onart/contracts';
import type { GpuProbe } from '@onart/core';

/** The id of the hand-placed Qwen of the user (what `llm.local.active` stores). */
export const QWEN_ID = 'Qwen3.5-4B-Q6_K.gguf';

const holder = worldHolder({ prefix: 'llm-world' });

/**
 * Registers the hooks that make and remove the temp folders and stop the studios and fakes; call once per test file.
 * `scope` `file`: one studio built in a `beforeAll` serves every test of the file.
 */
export const useLlmWorld = (scope?: KitScope): void => {
  holder.use(scope);
};

/** What a test varies about the studio. */
export interface LlmOptions {
  /**
   * The `llm` section of `config.json` (default: the studio source with the hand-placed Qwen active; `null`: no source
   * named, so external). Its `baseUrl` defaults to a closed local port, never the real default address.
   */
  config?: Record<string, unknown> | null;
  /** Put the hand-placed Qwen and its projector in the models root (default true). */
  qwen?: boolean;
  /** The GPU's total memory the fit is judged against; null = no GPU reading (default 12 GB). */
  gpuTotalMb?: number | null;
  /** Replaces the GPU probe (a test that moves the card's free memory itself); `gpuTotalMb` is then ignored. */
  gpu?: GpuProbe;
  /** The level of `logs/studio.log` (default `info`). */
  logLevel?: string;
  /** Replaces the engines (default: the fake ComfyUI and the stub, neither of which uses the GPU). */
  engines?: EngineSetupFactory;
  /** Replaces parts of the hub's overrides (the `fetch`, the roots and the free space are set). */
  hub?: LoraHubOverrides;
  /** Replaces parts of the LLM overrides (the launcher, probe, process table, exe and port are set). */
  llm?: LlmOverrides;
  /** Free bytes the download chain's disk probe reports. */
  freeBytes?: number;
  /** The undo window of a delete; the real 60 s otherwise. */
  deletion?: DeletionOverrides;
  /** No launcher, as `createApp` builds a studio by default; the exe stays the world's own (a start fails `other`). */
  noLaunch?: boolean;
  /** Runs after the folders and files are made and before the studio starts: seed `run/llm.json`, a foreign process… */
  before?: (context: {
    readonly dataDir: string;
    readonly root: string;
    readonly exe: string;
    readonly host: FakeLlamaHost;
  }) => void;
}

/** A running test studio over a fake llama-server machine and a fake Hugging Face. */
export interface LlmHarness {
  readonly client: Client;
  readonly studio: RunningStudio;
  readonly app: StudioApp;
  readonly hf: FakeHf;
  readonly host: FakeLlamaHost;
  /** The only port the runtime may take. */
  readonly port: number;
  /** The writable model root. */
  readonly root: string;
  readonly dataDir: string;
  /** The text of `config.json` as it is now. */
  readonly configText: () => string;
  /** Every event of this type so far. */
  readonly events: (type: StudioEvent['type']) => StudioEvent[];
}

/** A GPU probe with `totalMb` of memory (and 2 GB in use), or none: the fit marks of the catalog are judged against it. */
const fakeGpu = (totalMb: number | null): GpuProbe => ({
  read: () =>
    Promise.resolve(
      totalMb === null
        ? null
        : { name: 'RTX 3080 Ti', totalMb, freeMb: totalMb - 2000, foreign: [] },
    ),
});

/** The hand-placed Qwen and its projector, as the user has them in `models\llm`. */
const placeQwen = (root: string): void => {
  mkdirSync(join(root, 'llm'), { recursive: true });
  writeFileSync(join(root, 'llm', QWEN_ID), qwenQ6Bytes());
  writeFileSync(join(root, 'llm', 'mmproj-F16.gguf'), qwenProjectorBytes());
};

/** The fakes and folders a studio of the harness is built over. */
interface Parts {
  readonly hf: FakeHf;
  readonly host: FakeLlamaHost;
  readonly port: number;
  readonly root: string;
  readonly exe: string;
}

/** The studio's doors: a fake GPU, the fake Hugging Face for both hubs and the downloader, and the fake llama-server machine. */
const appOptions = (
  options: LlmOptions,
  { hf, host, port, root, exe }: Parts,
): StudioAppOptions => {
  const total = options.gpuTotalMb === undefined ? 12_288 : options.gpuTotalMb;
  return {
    engines: options.engines ?? fakeEngines,
    gpu: options.gpu ?? fakeGpu(total),
    missingFiles: () => Promise.resolve([]),
    ...hfDoors(hf, root, options),
    ...(options.deletion && { deletion: options.deletion }),
    ...(options.logLevel === undefined ? {} : { logLevel: options.logLevel }),
    // `noLaunch` keeps the world's own exe, so the result never depends on this PC's `engines\llama`, and the fake process
    // table and port: the real one looks at each port of the range (the user's own llama-server holds 9250) before the missing
    // launcher is even tried
    ...(options.noLaunch === true
      ? { llm: { exe, info: host.info, portProbe: host.portProbe, ports: [port] } }
      : {
          llm: {
            launcher: host.launcher,
            probe: host.probe,
            logs: host.logs,
            info: host.info,
            portProbe: host.portProbe,
            exe,
            ports: [port],
            debounceMs: 20,
            opener: { open: () => Promise.resolve() },
            ...options.llm,
          },
        }),
  };
};

/**
 * A studio over temp roots, a fake Hugging Face with the GGUF repos and a fake llama-server machine on one free port. The
 * real network, the user's model folders, his llama-server and the GPU are never touched; no process is spawned.
 */
export const startLlm = async (options: LlmOptions = {}): Promise<LlmHarness> => {
  const kit = holder.get();
  const base = kit.base();
  const hf = kit.keep(await startFakeHf({ repos: ggufRepos(), lists: {} }));
  const host = makeFakeLlamaHost();
  kit.keep({ stop: () => host.close() });
  const port = await freeLocalPort();
  const root = join(base, 'models');
  mkdirSync(root, { recursive: true });
  if (options.qwen !== false) {
    placeQwen(root);
  }
  const dataDir = join(base, 'data');
  mkdirSync(dataDir, { recursive: true });
  const exe = join(base, 'engines', 'llama', 'llama-server.exe');
  mkdirSync(join(base, 'engines', 'llama'), { recursive: true });
  writeFileSync(exe, '');
  // The external address is always a closed local port unless the test names one: the default (127.0.0.1:8080) is
  // where the user's own LLM server may listen, and a test must not depend on it.
  const closed = `http://127.0.0.1:${String(await freeLocalPort())}/v1`;
  const llmSection =
    options.config === undefined
      ? { source: 'studio', local: { active: QWEN_ID } }
      : (options.config ?? {});
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({ llm: { baseUrl: closed, ...llmSection } }),
  );
  options.before?.({ dataDir, root, exe, host });
  const { app, studio, client } = await kit.start({
    dataDir,
    modelsHome: root, // the studio's download root: the only one a delete may move files out of
    options: appOptions(options, { hf, host, port, root, exe }),
  });
  return {
    client,
    studio,
    app,
    hf,
    host,
    port,
    root,
    dataDir,
    configText: () => readFileSync(join(dataDir, 'config.json'), 'utf8'),
    events: (type) => eventsOf(studio, type),
  };
};
