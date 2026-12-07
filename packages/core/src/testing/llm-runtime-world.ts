import { makeLlmCatalog, makeLlmRuntime } from '../llm-runtime/index.ts';
import {
  makeFakeLlama,
  makeMemoryLlmFiles,
  makeMemoryLlmHashCache,
  makeMemoryLlmLoads,
  makeMemoryLlmOrigins,
  makeMemoryLlmRecords,
  makeSteppedTime,
  modelHeader,
  projectorHeader,
} from '../llm-runtime/testing/index.ts';
import { makeFakeGpu, makeFakeMemory, makeSequentialIds } from '../system/testing/index.ts';
import { flush, setup as setupScheduler } from './scheduler-fixture.ts';

import type { LlmRuntimeConfig } from '../llm-runtime/index.ts';
import type { MemoryLlmFiles } from '../llm-runtime/testing/index.ts';
import type { LlmServerStatus, MemoryPlacement } from '@onart/contracts';

export { flush } from './scheduler-fixture.ts';

// A runtime over the real scheduler (its GPU lane, leases and queue) and a fake llama-server, with the two installed
// models of the tests: the hand-placed Qwen with its projector, and a downloaded Gemma. Used by the runtime's tests.

export const HOME = 'E:\\MyStudio\\models';
export const EXE = 'E:\\MyStudio\\engines\\llama\\llama-server.exe';
const MIB = 1024 * 1024;
export const QWEN = 'Qwen3.5-4B-Q6_K.gguf';
export const GEMMA = 'hf/unsloth/gemma-4-E4B-it-GGUF/gemma-4-E4B-it-Q4_K_M.gguf';
const PORTS = [9250, 9251, 9252];

export const EXTERNAL = {
  baseUrl: 'http://127.0.0.1:8080/v1',
  model: 'qwen3.5-4b',
  apiKey: 'secret',
  temperature: 0.4,
  timeoutMs: 60_000,
} as const;

/** Puts the two installed models on the fake disk: the hand-placed Qwen with its projector, and a downloaded Gemma. */
const seedModels = (files: MemoryLlmFiles): MemoryLlmFiles => {
  files.put(`${HOME}\\llm\\${QWEN}`, {
    head: modelHeader({
      architecture: 'qwen35',
      name: 'Qwen3.5 4B',
      headsKv: 4,
      keyLength: 256,
      valueLength: 256,
      fullAttentionInterval: 4,
    }),
    bytes: 3500 * MIB,
  });
  files.put(`${HOME}\\llm\\mmproj-F16.gguf`, { head: projectorHeader(), bytes: 640 * MIB });
  files.put(`${HOME}\\llm\\${GEMMA.replaceAll('/', '\\')}`, {
    head: modelHeader({
      architecture: 'gemma4',
      name: 'Gemma 4 E4B',
      headsKv: 2,
      keyLength: 256,
      valueLength: 256,
    }),
    bytes: 5000 * MIB,
  });
  return files;
};

/** The installed-model catalog over the fake disk, a 12 GB GPU and 64 GB of RAM, reading the user's overrides from `config`. */
const catalogOf = (files: MemoryLlmFiles, config: () => LlmRuntimeConfig) =>
  makeLlmCatalog({
    files,
    hashes: makeMemoryLlmHashCache(),
    origins: makeMemoryLlmOrigins(),
    gpu: makeFakeGpu({ name: 'RTX 3080 Ti', totalMb: 12_288, freeMb: 10_000, foreign: [] }),
    memory: makeFakeMemory({ totalMb: 65_536, freeMb: 40_000 }),
    roots: () => [{ path: HOME, readOnly: false }],
    overrides: () => config().models,
  });

type Catalog = ReturnType<typeof makeLlmCatalog>;

/**
 * The catalog with a gate on its next `resolve` (the runtime's next look at the settings): `parkNextLook()` makes it
 * wait until the returned function runs, to land a change between a lease's queueing and its turn.
 */
const gatedCatalog = (real: Catalog) => {
  let parked: Promise<void> | undefined;
  const catalog: Catalog = {
    ...real,
    resolve: async (id) => {
      const gate = parked;
      parked = undefined;
      await gate;
      return real.resolve(id);
    },
  };
  const parkNextLook = (): (() => void) => {
    let release: () => void = () => undefined;
    parked = new Promise<void>((resolve) => {
      release = resolve;
    });
    return release;
  };
  return { catalog, parkNextLook };
};

/** What `world` can be told besides the settings. */
interface WorldOptions {
  hold?: boolean;
  /** Whether the external server answers (`LlmRuntimeDeps.externalReachable`); absent = the runtime is not told. */
  externalReachable?: () => Promise<boolean>;
  /** The GPU the lane reads, e.g. a tight one (`gpu(2000)` from the scheduler fixture); default the fixture's roomy 8000. */
  gpu?: NonNullable<Parameters<typeof setupScheduler>[0]>['gpu'];
  /** The free VRAM the room check reads, MB, with no llama-server of ours on the card (default 8000): a load that needs more is refused. */
  freeMb?: number;
  /**
   * The VRAM our llama-server holds while its process runs, MB (default 0): the room check reads the card less it while a
   * fake process of ours is alive, as a real reading would, so a load that judges the room beside the server it replaces is
   * refused. Also what a start's delta measures.
   */
  serverMb?: number;
  /** «Мовні моделі: Автоматично» (`LlmRuntimeDeps.autoLoad`), switchable at any time through the returned `auto` ref. */
  auto?: boolean;
  /** The user's extra start flags (`LlmRuntimeDeps.extraArgs`): read at every spawn; none unless given. */
  extraArgs?: () => Promise<readonly string[]>;
  /** The helper's chosen place (`LlmRuntimeDeps.place`), `vram` unless given. */
  place?: MemoryPlacement;
}

/**
 * The GPU room a test gives: the free VRAM is `freeMb` less `serverMb` while one of the fake's processes is alive; a load
 * that needs more than that is refused.
 */
const roomFor =
  (llama: { runs: readonly { exited: boolean }[] }, options: WorldOptions) => (needMb: number) => {
    const alive = llama.runs.some((run) => !run.exited);
    const freeMb = (options.freeMb ?? 8000) - (alive ? (options.serverMb ?? 0) : 0);
    return Promise.resolve({ fits: needMb <= freeMb, freeMb });
  };

/** The scheduler fixture a world's options ask for: `hold` makes a frame job keep the lane, `gpu` sets the card. */
const schedulerOf = (options: WorldOptions) =>
  setupScheduler({
    ...(options.hold === true && { act: () => 'hold' as const }),
    ...(options.gpu !== undefined && { gpu: options.gpu }),
  });

/** A call to the helper as the server's `leased()` makes it: one lease through `runtime.leasedCall`. */
const helperCaller =
  (runtime: ReturnType<typeof makeLlmRuntime>) =>
  <T>(
    n: number,
    work: () => Promise<T> = () => Promise.resolve('ok' as T),
    kind: 'prompt' | 'describe' = 'prompt',
  ): Promise<T> =>
    runtime.leasedCall(
      {
        lease: {
          id: `llm_000000100${String(n)}`,
          kind,
          label: `call ${String(n)}`,
          author: 'user',
        },
      },
      () => work(),
    );

/** `hold`: a frame job started with `sched.add(n)` keeps the lane until `sched.release(id)`. */
export const world = (initial: Partial<LlmRuntimeConfig> = {}, options: WorldOptions = {}) => {
  const sched = schedulerOf(options);
  const llama = makeFakeLlama();
  const time = makeSteppedTime();
  const records = makeMemoryLlmRecords();
  const loads = makeMemoryLlmLoads();
  const files = seedModels(makeMemoryLlmFiles());
  let config: LlmRuntimeConfig = {
    source: 'studio',
    active: QWEN,
    models: {},
    external: EXTERNAL,
    ...initial,
  };
  const exists = { value: true };
  const auto = { value: options.auto === true };
  const statuses: LlmServerStatus[] = [];
  const errors: unknown[] = [];
  const { catalog, parkNextLook } = gatedCatalog(catalogOf(files, () => config));
  const runtime = makeLlmRuntime({
    catalog,
    config: () => config,
    lease: (task, options) => sched.scheduler.withGpu(task, options),
    relabel: (id, label) => sched.scheduler.relabelLease(id, label),
    checkRoom: roomFor(llama, options),
    ids: makeSequentialIds(),
    timers: sched.timers,
    clock: time.clock,
    sleep: time.sleep,
    launcher: llama.launcher,
    probe: llama.probe,
    records,
    loads,
    logs: llama.logs,
    info: llama.info,
    portProbe: llama.portProbe,
    exe: () => EXE,
    exeExists: () => Promise.resolve(exists.value),
    logFile: 'E:\\MyStudio\\data\\logs\\llm.log',
    ports: PORTS,
    externalReachable: options.externalReachable,
    autoLoad: () => auto.value,
    place: () => options.place ?? 'vram',
    extraArgs: options.extraArgs,
    onStatus: (status) => statuses.push(status),
    onError: (error) => errors.push(error),
  });
  /** Changes the settings and tells the runtime, as the server does after `settings.set`. */
  const change = async (patch: Partial<LlmRuntimeConfig>): Promise<void> => {
    config = { ...config, ...patch };
    runtime.applySettings();
    sched.timers.advance(500);
    await flush();
  };
  const callHelper = helperCaller(runtime);
  const queue = () => sched.scheduler.status().llm;
  return {
    sched,
    llama,
    time,
    records,
    loads,
    files,
    runtime,
    catalog,
    statuses,
    errors,
    exists,
    auto,
    change,
    callHelper,
    parkNextLook,
    queue,
    config: () => config,
  };
};
