/**
 * The engines and the card of the test world: the fake ComfyUI and the stub as two engines that hold
 * parts as the switches say, and the fake nvidia-smi that counts what they hold. Split out of `world.ts` for its size limit.
 */
import { join } from 'node:path';

import { loadEngineObjectInfo } from '@onart/comfy-template';
import { AppError, DOOR_REFUSAL, loaderTableOf } from '@onart/contracts';
import { makeEngineRegistry } from '@onart/core';
import { makeStubEngine } from '@onart/infra';

import { registryOver, remoteParts } from '../../remote-engines.ts';
import { makeFakeComfyEngine } from '../fake-comfy-engine.ts';

import type { EngineStatus } from '@onart/contracts';
import type { Engine } from '@onart/core';
import type { EngineSetupFactory, FalOptions } from '../../engines.ts';
import type { FakeLlamaHost } from '../fake-llama.ts';
import type { Switches } from './fake-network.ts';

/** What the world's card reads of ours: the engines that hold parts, kept to count them in the fake nvidia-smi. */
export interface Ours {
  engines: Engine[];
}

/**
 * The parts of the world's engines (the stub and the fake ComfyUI) as the switches say (`memory` scene): out of memory at
 * start, slow to load, failing or crashing the engine. Every field is read when it is needed, so a preset changes them under
 * a running world. A crash is announced as the supervisor would (`failed`, then stopped: the engine is not restarted), so
 * the memory writes every part's exit with cause `engine-exit`, not as a change the engine made. The two engines play the
 * one GPU process of the studio, so a crash in either empties both: a part the other still held would be read back at once.
 */
const engineMemoryOf = (
  switches: Switches,
  onState: Parameters<EngineSetupFactory>[0]['onState'],
  ours: Ours,
) => ({
  get startAbsent() {
    return switches.stubMemory.startAbsent;
  },
  get loadMs() {
    return switches.stubMemory.loadMs;
  },
  failLoad: () =>
    switches.stubMemory.failLoad
      ? new AppError('ENGINE_FAILED', 'CUDA out of memory while the part loaded', {
          details: { kind: 'oom' },
        })
      : undefined,
  crashLoad: () => {
    if (!switches.stubMemory.crashLoad) {
      return false;
    }
    for (const engine of ours.engines) {
      void engine.free(); // both fakes drop their held parts at once (a map cleared, then a resolved promise)
    }
    onState({ kind: 'comfy', state: 'failed', model: null, message: 'the world’s engine crashed' });
    onState({ kind: 'comfy', state: 'stopped', model: null });
    return true;
  },
});

/**
 * The engine as the world's status reads it: ready once either fake was asked to run (a job, `system.startEngine`), stopped
 * once either was stopped or crashed, as the real supervisor's state follows its process. The fakes have no process of their own.
 */
const followingState = <T extends Engine>(
  engine: T,
  note: (state: 'ready' | 'stopped') => void,
): T => ({
  ...engine,
  ensureRunning: async () => {
    await engine.ensureRunning();
    note('ready');
  },
  stop: async () => {
    await engine.stop();
    note('stopped');
  },
});

/** What the fake ComfyUI answers while it is switched off as not installed. */
const ENGINE_MISSING_TEXT = 'ComfyUI is not installed (the test world switched its engine off)';

/** The engines: the fake ComfyUI (flat PNGs) and the stub, both holding parts, the stub's pace being a switch. */
export const worldEngineSetup =
  (
    switches: Switches,
    ours: Ours,
    servers: {
      readonly fal: FalOptions;
      readonly openrouter: FalOptions;
      readonly openaiImages: FalOptions;
    },
  ): EngineSetupFactory =>
  async (context) => {
    const remote = await remoteParts({ ...context, ...servers });
    const engineDir = join(context.dataDir, 'engine');
    const loaders = loaderTableOf(await loadEngineObjectInfo());
    let status: EngineStatus = { kind: 'comfy', state: 'stopped', model: null };
    const onState = (next: EngineStatus): void => {
      status = next;
      context.onState(next);
    };
    const memory = engineMemoryOf(switches, onState, ours);
    const options = {
      engineDir,
      get stepMs() {
        return switches.stubStepMs;
      },
      fail: () => switches.jobFailure,
      memory,
    };
    const note = (state: 'ready' | 'stopped'): void => {
      if (status.state !== state) {
        onState({ kind: 'comfy', state, model: null });
      }
    };
    const stub = followingState(makeStubEngine(options), note);
    const comfy = followingState(makeFakeComfyEngine(engineDir, memory, loaders), note);
    ours.engines = [stub, comfy];
    const local = makeEngineRegistry([
      {
        engine: comfy,
        version: 'fake comfy',
        lock: 'lock.fake',
        // read at every use: the `memory` scene makes both models GPU models, the others keep them on the CPU
        get usesGpu() {
          return switches.stubMemory.onGpu;
        },
        // read at every use: `engine/missing` takes the fake ComfyUI out of use as a clean PC's stand-in is
        get suspended() {
          return switches.engineMissing ? ENGINE_MISSING_TEXT : undefined;
        },
        get suspendedReason() {
          return switches.engineMissing ? DOOR_REFUSAL.engineMissing : undefined;
        },
      },
      {
        engine: stub,
        version: 'stub 1',
        lock: 'stub.1',
        get usesGpu() {
          return switches.stubMemory.onGpu;
        },
      },
    ]);
    return {
      // the models of every cloud type are added: no process, out of use while no key is stored (the `cloud` scene stores some); their fake servers are the world's
      registry: registryOver(() => local.all(), remote),
      status: () => status,
      prices: remote.prices,
      remoteAdapters: remote.adapters,
    };
  };

/** The VRAM the fake llama-server takes while it runs (what its load measures: the delta of the card's free memory). */
const LLM_VRAM_MB = 800;

/** The VRAM of the engines' held parts, in MB (they sit in VRAM only when loaded there). */
const heldVramMb = async (ours: Ours): Promise<number> => {
  let held = 0;
  for (const engine of ours.engines) {
    const reading = await engine.memory?.();
    held += (reading?.held ?? []).reduce((sum, part) => sum + part.vramBytes / 1024 ** 2, 0);
  }
  return held;
};

/**
 * The GPU the world reports: none until a preset (`llm/gpu`) gives it a size, so the fit marks have something to judge. With
 * `switches.gpuOthers` (the `memory` scene) the card is a whole fake nvidia-smi: other programs use `usedMb` and are named,
 * and what is ours comes on top, so an offload or an unload gives its memory back.
 */
export const gpuOf = async (switches: Switches, ours: Ours, llama: FakeLlamaHost) => {
  if (switches.gpuFails) {
    throw new Error('nvidia-smi failed');
  }
  const total = switches.gpuTotalMb;
  if (total === undefined) {
    return null;
  }
  const others = switches.gpuOthers;
  const cards = switches.gpuCards === undefined ? {} : { cards: switches.gpuCards };
  if (others === undefined) {
    return { name: 'World GPU', totalMb: total, freeMb: total - 2000, foreign: [], ...cards };
  }
  const llmMb = llama.processes.length > llama.terminated.length ? LLM_VRAM_MB : 0;
  const used = others.usedMb + (await heldVramMb(ours)) + llmMb;
  return {
    name: 'World GPU',
    totalMb: total,
    freeMb: Math.max(0, total - used),
    foreign: others.foreign,
    ...cards,
  };
};
