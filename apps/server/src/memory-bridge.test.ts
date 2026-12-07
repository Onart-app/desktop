import { describe, expect, it } from 'vitest';

import { makeFixedClock, makeMemoryEventBus } from '@onart/core/testing';

import { makeMemoryBridge } from './memory-bridge.ts';

import type { EngineLatent, EnginePart } from '@onart/core';

const DIFFUSION = 'diffusion:0123456789abcdef';
const ENCODER = 'textEncoder:fedcba9876543210';
const LATENT: EngineLatent = { decoder: 'taef1_decoder', rgb: true, factor: 8 };

/** A bridge over one engine whose memory reading holds the two parts, the model's latent format on the diffusion one. */
const bridgeOver = (told: [string, EngineLatent][]) => {
  const engine = {
    memory: () =>
      Promise.resolve({
        held: [
          { key: DIFFUSION, class: 'UNETLoader', sizeBytes: 1, vramBytes: 1, latent: LATENT },
          { key: ENCODER, class: 'CLIPLoader', sizeBytes: 1, vramBytes: 1 },
        ],
        untracked: [],
        reservedBytes: 0,
        allocatedBytes: 0,
      }),
  };
  const registry = { all: () => [{ engine }], get: () => ({ engine }) };
  return makeMemoryBridge({
    bus: makeMemoryEventBus(makeFixedClock('2026-01-01T00:00:00Z')),
    registry: registry as never,
    gpu: { read: () => Promise.resolve(null) },
    decoders: {
      learn: (file, latent) => {
        told.push([file, latent]);
      },
    },
  });
};

describe('the memory bridge', () => {
  it('tells the latent format a held diffusion part reports together with the file the studio named for it, and nothing for a part it does not know', async () => {
    const told: [string, EngineLatent][] = [];
    const bridge = bridgeOver(told);
    await bridge.engine.memory();
    expect(told).toEqual([]); // the studio has named no part yet: a key alone says no file

    const parts: EnginePart[] = [
      { key: DIFFUSION, role: 'diffusion', class: 'UNETLoader', file: 'flux1-dev.safetensors' },
      { key: ENCODER, role: 'textEncoder', class: 'CLIPLoader', file: 't5.safetensors' },
    ];
    bridge.noteParts('comfy', parts);
    await bridge.engine.memory();
    expect(told).toEqual([['flux1-dev.safetensors', LATENT]]);
  });
});
