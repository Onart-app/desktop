import { describe, expect, it } from 'vitest';

import { decideRoom } from '../domain/room.ts';
import { makeServiceWorld } from '../testing/service-world.ts';

import type { ChosenPart } from './memory-service.ts';

// The room a job's gate reads when its text encoder computes on the processor: a 12 GB card, Qwen-Image 2.1 Turbo loaded.

const MIB = 1024 * 1024;
const DIFFUSION = 'diffusion:aaaaaaaaaaaaaaaa';
const VAE = 'vae:bbbbbbbbbbbbbbbb';
const ENCODER = 'textEncoder:cccccccccccccccc';

const part = (
  key: string,
  role: string,
  sizeMb: number,
  device: ChosenPart['device'],
): ChosenPart => ({
  spec: { key, role, class: 'Loader' },
  name: key,
  models: ['qwen-image-2-1-turbo'],
  device,
  sizeMb,
  sizeFrom: 'file',
  auto: true,
});

describe('the room of a frame whose text encoder runs on the processor', () => {
  it('lets the frame go beside its loaded model: the encoder is never a part the frame still has to put on the card', async () => {
    const world = makeServiceWorld({
      // 12 288 MB: other programs 1 200, the engine's context 400, the model 6 920 and the VAE 644 on the card
      gpu: {
        name: 'NVIDIA GeForce RTX 3080 Ti',
        totalMb: 12288,
        freeMb: 12288 - 1200 - 400 - 6920 - 644,
        foreign: [{ pid: 7, name: 'Discord.exe' }],
        utilizationPct: 0,
      },
    });
    world.service.choose([
      part(DIFFUSION, 'diffusion', 6920, 'gpu'),
      part(VAE, 'vae', 644, 'gpu'),
      part(ENCODER, 'textEncoder', 8917, 'cpu'),
    ]);
    const held = (key: string, sizeMb: number, vramMb: number) =>
      world.engine.held.set(key, {
        key,
        class: 'Loader',
        sizeBytes: sizeMb * MIB,
        vramBytes: vramMb * MIB,
      });
    held(DIFFUSION, 6920, 6920);
    held(VAE, 644, 644);
    held(ENCODER, 8917, 0);

    const room = await world.service.room([DIFFUSION, VAE, ENCODER]);

    expect(decideRoom({ kind: 'gate', floorMb: 4096, workMb: 1536 }, room)).toMatchObject({
      go: true,
      room: { needMb: 1536 },
    });
  });
});
