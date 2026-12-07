import { join } from 'node:path';

import { makeEngineRegistry } from '@onart/core';
import { makeStubEngine } from '@onart/infra';

import { makeFakeComfyEngine } from './fake-comfy-engine.ts';

import type { EngineSetupFactory } from '../engines.ts';
import type { GpuStatus } from '@onart/contracts';
import type { Engine, GpuProbe } from '@onart/core';

/** The card the fake nvidia-smi reads: a test moves its free memory and its other programs. */
interface Card {
  freeMb: number;
  foreign: GpuStatus['foreign'];
  /** What else of ours sits on the card (the LLM server while it runs). */
  takenMb: () => number;
}

/**
 * The stub engine on the GPU with its parts absent at start, the fake ComfyUI (not started) and a fake card (nvidia-smi):
 * `card.freeMb` is what is free while none of the stub's parts sits in VRAM, so an offload gives the card back what the part held.
 * `fail` picks the failure the stub plays for a job (see `makeStubEngine`).
 */
export const memoryRig = (
  afterStep?: (step: number) => Promise<void>,
  beforeRead?: () => Promise<void>,
  fail?: Parameters<typeof makeStubEngine>[0]['fail'],
) => {
  const card: Card = { freeMb: 22_000, foreign: [], takenMb: () => 0 };
  let stub: Engine | undefined;
  const gpu: GpuProbe = {
    read: async () => {
      await beforeRead?.();
      const held = (await stub?.memory?.())?.held ?? [];
      const heldMb = held.reduce((sum, part) => sum + part.vramBytes / 1024 ** 2, 0);
      return {
        name: 'RTX 3090',
        totalMb: 24_576,
        freeMb: card.freeMb - heldMb - card.takenMb(),
        foreign: card.foreign,
      };
    },
  };
  const engines: EngineSetupFactory = (context) => {
    stub = makeStubEngine({
      engineDir: join(context.dataDir, 'engine'),
      ...(afterStep === undefined ? {} : { afterStep }),
      ...(fail === undefined ? {} : { fail }),
      memory: { startAbsent: true },
    });
    return Promise.resolve({
      registry: makeEngineRegistry([
        {
          engine: makeFakeComfyEngine(join(context.dataDir, 'engine')),
          version: 'fake comfy',
          lock: 'lock.test',
          usesGpu: false,
        },
        { engine: stub, version: 'stub 1', lock: 'stub.1', usesGpu: true },
      ]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    });
  };
  return { card, gpu, engines };
};
