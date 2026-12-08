import { describe, expect, it } from 'vitest';

import { WORK_MB } from '../domain/gpu-gate.ts';
import { decideRoom } from '../../memory/index.ts';
import { flush, gpu, id, partOf, setup } from '../../testing/scheduler-fixture.ts';

import type { EnginePart } from '../../memory/index.ts';

const TOTAL_MB = 12288;
const ENGINE_CONTEXT_MB = 300;
const DIFFUSION_MB = 8200;
const VAE_MB = 160;

/** One part of the job's model by its role. */
const at = (role: 'diffusion' | 'textEncoder' | 'vae'): EnginePart => ({
  ...partOf('a'),
  key: `${role}:0000000000000001`,
  role,
});

/**
 * A 12 GB card with the helper on the CPU: the model's 8200 MB diffusion part on the card, its 4000 MB encoder in RAM, the
 * VAE 160 MB on the card, the engine's context 300 MB, and `othersMb` held by other programs; `helper`: the helper holds `mb`
 * in VRAM instead, placed `auto` (the studio's to park) or fixed.
 */
const card = (othersMb: number, helper?: { readonly mb: number; readonly auto: boolean }) =>
  setup({
    gpu: gpu(TOTAL_MB - othersMb - ENGINE_CONTEXT_MB - DIFFUSION_MB - VAE_MB - (helper?.mb ?? 0)),
    engineMb: ENGINE_CONTEXT_MB + DIFFUSION_MB + VAE_MB,
    ...(helper === undefined ? {} : { llmMb: helper.mb, llmParkable: helper.auto }),
    parts: () => [at('diffusion'), at('textEncoder'), at('vae')],
    partsMb: {
      'diffusion:0000000000000001': { sizeMb: DIFFUSION_MB, vramMb: DIFFUSION_MB },
      'textEncoder:0000000000000001': { sizeMb: 4000, vramMb: 0 },
      'vae:0000000000000001': { sizeMb: VAE_MB, vramMb: VAE_MB },
    },
  });

describe('the GPU gate on a 12 GB card with the helper in RAM', () => {
  it('starts a frame whose model the load put on the card: it needs only its working room beside it', async () => {
    // the desktop's 1000 MB: 10 988 MB was free, and the engine's count (8200 x 1.1 + 1536 = 10 556) put the model on the card
    const beforeLoad = decideRoom(
      { kind: 'engine', needMb: DIFFUSION_MB, to: 'auto' },
      {
        gpu: { totalMb: TOTAL_MB, freeMb: TOTAL_MB - 1000 - ENGINE_CONTEXT_MB },
        ram: { freeMb: 30000 },
        ours: [],
        llm: null,
        engineMb: ENGINE_CONTEXT_MB,
        engineCacheMb: 0,
        foreign: [],
      },
    );
    expect(beforeLoad.place).toBe('vram');
    const t = card(1000); // 2628 MB free beside it, short of the 4096 MB floor
    t.add(1);
    await flush();

    expect(t.state(1)).toBe('done');
    expect(t.started).toEqual([id(1)]);
    expect(t.memory.asked).toEqual([]);
  });

  it('says at once that waiting never makes the room when other programs take even the working room', async () => {
    const t = card(2500); // 1128 MB free and the VAE's 160 MB: short of 1536 MB, and nothing of ours to free
    t.add(1);
    await flush();

    expect(t.state(1)).toBe('waiting_gpu');
    expect(t.started).toEqual([]);
    const waitingFor = t.jobs.findById(id(1))?.waitingFor;
    expect(waitingFor?.kind === 'room' ? waitingFor.room : undefined).toMatchObject({
      needMb: WORK_MB,
      freeMb: 1128,
      note: 'no-fit',
      holders: [
        { who: 'others', mb: 2500 },
        { who: 'ours', mb: DIFFUSION_MB + VAE_MB },
      ],
    });
    expect(t.memory.asked).toEqual([]);
  });
});

describe('the GPU gate on a 12 GB card with the helper in VRAM', () => {
  const HELPER_MB = 2500;

  it('moves an auto helper out of VRAM when the frame is short by less than it holds, and the frame starts', async () => {
    // 1000 MB of others: 128 MB free and the VAE's 160 MB, short of the 1536 MB working room by 1248 MB, which the helper covers
    const t = card(1000, { mb: HELPER_MB, auto: true });
    t.add(1);
    await flush();

    expect(t.state(1)).toBe('done');
    expect(t.started).toEqual([id(1)]);
    expect(t.memory.asked).toHaveLength(1);
    expect(t.memory.asked[0]).toMatchObject({
      act: 'park',
      keys: ['llm'],
      cause: { kind: 'room', by: 'a' },
    });
  });

  it('keeps an auto helper in VRAM while the working room fits beside it', async () => {
    // nothing else on the card and a 2000 MB helper: 1628 MB free and the VAE's 160 MB cover the 1536 MB working room
    const t = card(0, { mb: 2000, auto: true });
    t.add(1);
    await flush();

    expect(t.state(1)).toBe('done');
    expect(t.started).toEqual([id(1)]);
    expect(t.memory.asked).toEqual([]);
  });

  it('never moves a helper fixed to VRAM: the frame waits and its room names the helper to unload', async () => {
    const t = card(1000, { mb: HELPER_MB, auto: false });
    t.add(1);
    await flush();

    expect(t.state(1)).toBe('waiting_gpu');
    expect(t.started).toEqual([]);
    expect(t.memory.asked).toEqual([]);
    const waitingFor = t.jobs.findById(id(1))?.waitingFor;
    const room = waitingFor?.kind === 'room' ? waitingFor.room : undefined;
    expect(room).toMatchObject({ needMb: WORK_MB, freeMb: 128 });
    expect(room?.note).toBeUndefined();
    expect(room?.holders).toContainEqual(expect.objectContaining({ who: 'llm', mb: HELPER_MB }));
  });

  it('keeps no-fit when the lack is beyond what the helper holds, and moves nothing', async () => {
    // 2500 MB of others and a 500 MB helper: short by 1748 MB, more than the helper's 500 MB
    const t = card(2500, { mb: 500, auto: true });
    t.add(1);
    await flush();

    expect(t.state(1)).toBe('waiting_gpu');
    expect(t.memory.asked).toEqual([]);
    const waitingFor = t.jobs.findById(id(1))?.waitingFor;
    expect(waitingFor?.kind === 'room' ? waitingFor.room : undefined).toMatchObject({
      note: 'no-fit',
    });
  });
});
