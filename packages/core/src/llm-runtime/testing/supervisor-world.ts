import { makeLlmSupervisor } from '../application/llm-supervisor.ts';
import { makeFakeLlama, makeSteppedTime } from './fake-llama.ts';
import { makeMemoryLlmLoads, makeMemoryLlmRecords } from './memory.ts';

import type { LlmSupervisor } from '../application/llm-supervisor.ts';
import type { LlmTarget } from '../application/llm-target.ts';
import type { FakeLlama, SteppedTime } from './fake-llama.ts';
import type { MemoryLlmLoads, MemoryLlmRecords } from './memory.ts';

/** Where the fake engine lives. */
export const SUPERVISOR_EXE = 'E:\\MyStudio\\engines\\llama\\llama-server.exe';
/** The log file the supervisor is told to append to. */
export const SUPERVISOR_LOG = 'E:\\MyStudio\\data\\logs\\llm.log';
/** The ports the supervisor may take. */
export const SUPERVISOR_PORTS = [9250, 9251, 9252] as const;

/** The hand-placed Qwen with its projector, fully on the GPU. */
export const QWEN: LlmTarget = {
  id: 'Qwen3.5-4B-Q6_K.gguf',
  modelPath: 'E:\\MyStudio\\models\\llm\\Qwen3.5-4B-Q6_K.gguf',
  projectorPath: 'E:\\MyStudio\\models\\llm\\mmproj-F16.gguf',
  context: 8192,
  device: 'gpu',
  fit: 'full',
  loadBytes: 4_200_000_000,
};

/** A downloaded text-only model that only partly fits. */
export const GEMMA: LlmTarget = {
  id: 'hf/unsloth/gemma-4-E4B-it-GGUF/gemma-4-E4B-it-Q4_K_M.gguf',
  modelPath:
    'E:\\MyStudio\\models\\llm\\hf\\unsloth\\gemma-4-E4B-it-GGUF\\gemma-4-E4B-it-Q4_K_M.gguf',
  context: 8192,
  device: 'gpu',
  fit: 'partial',
  loadBytes: 5_000_000_000,
};

/** A supervisor over a fake llama-server, with the levers a test pulls. */
export interface SupervisorWorld {
  readonly llama: FakeLlama;
  readonly time: SteppedTime;
  readonly records: MemoryLlmRecords;
  readonly loads: MemoryLlmLoads;
  readonly supervisor: LlmSupervisor;
  /** How often the supervisor said its state changed. */
  readonly changes: { count: number };
  /** Failures the supervisor reported that are no state of its own. */
  readonly errors: unknown[];
}

/** What `makeSupervisorWorld` can be given besides the defaults. */
export interface SupervisorWorldOptions {
  /** The free VRAM readings, in order (`LlmSupervisorDeps.freeMb`); absent = no reading, so no delta. */
  readonly freeMb?: () => Promise<number | undefined>;
}

/** Builds a supervisor over the fake: ports 9250–9252, a stepped clock, in-memory records. */
export const makeSupervisorWorld = (options: SupervisorWorldOptions = {}): SupervisorWorld => {
  const llama = makeFakeLlama();
  const time = makeSteppedTime();
  const records = makeMemoryLlmRecords();
  const loads = makeMemoryLlmLoads();
  const changes = { count: 0 };
  const errors: unknown[] = [];
  const supervisor = makeLlmSupervisor({
    launcher: llama.launcher,
    probe: llama.probe,
    records,
    loads,
    logs: llama.logs,
    info: llama.info,
    portProbe: llama.portProbe,
    clock: time.clock,
    sleep: time.sleep,
    exe: () => SUPERVISOR_EXE,
    logFile: SUPERVISOR_LOG,
    ports: SUPERVISOR_PORTS,
    onChange: () => {
      changes.count += 1;
    },
    onError: (error) => errors.push(error),
    ...(options.freeMb === undefined ? {} : { freeMb: options.freeMb }),
  });
  return { llama, time, records, loads, supervisor, changes, errors };
};

/** Lets pending promise work settle (a few microtask turns). */
export const flush = async (): Promise<void> => {
  for (let index = 0; index < 5; index += 1) {
    await Promise.resolve();
  }
};

/** An `LLM_UNAVAILABLE` that says `failed` with this failure. */
export const failedWith = (
  failure: string,
): { code: 'LLM_UNAVAILABLE'; details: { reason: 'failed'; failure: string } } => ({
  code: 'LLM_UNAVAILABLE',
  details: { reason: 'failed', failure },
});
