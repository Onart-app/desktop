import { describe, expect, it } from 'vitest';

import { decideRoom, type RoomPart, type RoomSnapshot } from './room.ts';

// The gate of a Qwen-Image 2.1 Turbo frame on a 12 GB card (RTX 3080 Ti, 12 288 MB): the engine holds a 400 MB context beside
// the parts it holds on the card; the model's diffusion part is 6 920 MB, its VAE 644 MB, its text encoder 8 917 MB.

const GATE = { kind: 'gate', floorMb: 4096, workMb: 1536 } as const;
const CONTEXT_MB = 400;

/** The card with `othersMb` held by other programs and `onCardMb` of our parts on it. */
const card = (othersMb: number, onCardMb: number): RoomSnapshot => ({
  gpu: { totalMb: 12288, freeMb: 12288 - othersMb - CONTEXT_MB - onCardMb },
  ram: { freeMb: 20000 },
  ours: [],
  llm: null,
  engineMb: CONTEXT_MB + onCardMb,
  engineCacheMb: 0,
  foreign: ['Discord.exe'],
});

/** One of the frame's parts, `vramMb` of its `sizeMb` on the card. */
const part = (key: string, sizeMb: number, vramMb: number, onCpu = false): RoomPart => ({
  key,
  name: key,
  vramMb,
  sizeMb,
  inUse: true,
  placement: onCpu ? 'ram' : 'auto',
  onCpu,
});

const diffusion = (vramMb: number) => part('diffusion:0123456789abcdef', 6920, vramMb);
const vae = (vramMb: number) => part('vae:0123456789abcdef', 644, vramMb);
const encoder = (onCpu: boolean, key = 'textEncoder:0123456789abcdef') => part(key, 8917, 0, onCpu);

describe('the gate of a frame on a 12 GB card', () => {
  it('lets an img2img frame go with its model loaded whole and its text encoder on the processor, the encoder listed twice', () => {
    const twice = { ...encoder(true, 'textEncoder:fedcba9876543210'), inUse: false };
    const verdict = decideRoom(GATE, {
      ...card(1200, 6920 + 644),
      ours: [diffusion(6920), vae(644), encoder(true), twice],
    });
    expect(verdict).toMatchObject({ go: true, room: { needMb: 1536, freeMb: 3124 } });
  });

  it('lets a frame go whose text encoder on the video card still has to load: the parts of the other stages step aside for it', () => {
    const verdict = decideRoom(GATE, {
      ...card(1200, 6920 + 644),
      ours: [diffusion(6920), vae(644), encoder(false)],
    });
    expect(verdict).toMatchObject({ go: true, room: { needMb: 4096, freeMb: 3124 } });
  });

  it('refuses with no-fit a frame whose part to load has no room even with every part of ours off the card', () => {
    const verdict = decideRoom(GATE, {
      ...card(8500, 0),
      ours: [diffusion(0), vae(0), encoder(false)],
    });
    expect(verdict).toMatchObject({ go: false, room: { needMb: 4096, note: 'no-fit' } });
  });

  it('refuses with no-fit a frame whose working room alone is more than the card can give', () => {
    const verdict = decideRoom(
      { ...GATE, workMb: 11000 },
      { ...card(1200, 6920 + 644), ours: [diffusion(6920), vae(644), encoder(true)] },
    );
    expect(verdict).toMatchObject({ go: false, room: { needMb: 11000, note: 'no-fit' } });
  });
});
