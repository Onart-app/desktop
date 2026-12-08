import { describe, expect, it } from 'vitest';

import {
  decideRoom,
  frameFixedRefusal,
  shouldParkHelper,
  submitOffer,
  type RoomRequest,
  type RoomSnapshot,
} from './room.ts';

import type { Room } from '@onart/contracts';

const idle = (
  name: string,
  vramMb: number,
  key = `${name}:0123456789abcdef`,
  placement: 'vram' | 'ram' | 'auto' = 'auto',
) => ({
  key,
  name,
  vramMb,
  sizeMb: vramMb,
  inUse: false,
  placement,
});

/** The user's 3090 with the Qwen server idle (19 600 others, 4 400 free) and 60 000 MiB of RAM free, unless given. */
const snap = (overrides: Partial<RoomSnapshot> = {}): RoomSnapshot => ({
  gpu: { totalMb: 24576, freeMb: 4400 },
  ram: { freeMb: 60000 },
  ours: [],
  llm: null,
  engineMb: 0,
  engineCacheMb: 0,
  foreign: ['llama-server.exe'],
  ...overrides,
});

const DIFFUSION_MB = 6920;

/** One row of the table: a request, the room it meets, and what the verdict says. */
interface Row {
  readonly name: string;
  readonly request: RoomRequest;
  readonly snapshot: RoomSnapshot;
  readonly go: boolean;
  readonly note?: Room['note'];
  /** The refusal is of a fixed place (`vram` or `ram`): an explicit error for a job, not a wait. */
  readonly fixed?: boolean;
  readonly holders?: readonly string[];
  /** The figures the room carries: what is needed and what is free (of RAM for a `no-ram` refusal, else of VRAM). */
  readonly figures?: { readonly needMb: number; readonly freeMb: number };
  readonly offload?: readonly string[];
  /** The `auto` LLM is parked for the load. */
  readonly park?: boolean;
  /** Where an engine load goes. */
  readonly place?: 'vram' | 'ram';
}

const ROWS: Row[] = [
  {
    name: 'placed vram and it fits',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'vram' },
    snapshot: snap({ gpu: { totalMb: 24576, freeMb: 23900 } }),
    go: true,
    place: 'vram',
  },
  {
    name: 'placed vram that does not fit is refused, never split: other programs hold the room',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'vram' },
    snapshot: snap(),
    go: false,
    note: 'no-vram',
    fixed: true,
    holders: ['others'],
  },
  {
    name: 'placed vram steps our auto parts, the largest first, and only as many as it needs',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'vram' },
    snapshot: snap({
      ours: [
        idle('A', 3000, 'a:0123456789abcdef'),
        idle('B', 5000, 'b:0123456789abcdef'),
        idle('C', 1000, 'c:0123456789abcdef'),
      ],
    }),
    go: true,
    offload: ['b:0123456789abcdef'],
    place: 'vram',
  },
  {
    name: 'placed vram never steps a vram part, nor one a job uses: with nothing else to step it is refused',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'vram' },
    snapshot: snap({
      ours: [
        idle('A', 5000, 'a:0123456789abcdef', 'vram'),
        { ...idle('C', 5000, 'c:0123456789abcdef'), inUse: true },
      ],
    }),
    go: false,
    note: 'no-vram',
    fixed: true,
  },
  {
    name: 'placed vram parks the auto LLM when our parts are not enough, and only then',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'vram' },
    snapshot: snap({ llm: { name: 'Qwen', vramMb: 15000, parkable: true } }),
    go: true,
    park: true,
    place: 'vram',
  },
  {
    name: 'placed vram leaves an LLM that is not auto alone: it is refused',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'vram' },
    snapshot: snap({ llm: { name: 'Qwen', vramMb: 15000, parkable: false } }),
    go: false,
    note: 'no-vram',
    fixed: true,
  },
  {
    name: 'auto goes to VRAM when it fits',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'auto' },
    snapshot: snap({ gpu: { totalMb: 24576, freeMb: 23900 } }),
    go: true,
    place: 'vram',
  },
  {
    name: 'auto makes room: it steps an auto part to RAM and takes VRAM',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'auto' },
    snapshot: snap({
      ours: [idle('Remacri', 5000, 'r:0123456789abcdef')],
      llm: { name: 'Qwen', vramMb: 15000, parkable: true },
    }),
    go: true,
    offload: ['r:0123456789abcdef'],
    place: 'vram',
  },
  {
    name: 'auto that cannot make the room is never refused for VRAM: it is built in RAM and nothing moves',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'auto' },
    snapshot: snap({
      ours: [idle('Remacri', 1000, 'r:0123456789abcdef', 'vram')],
      llm: { name: 'Qwen', vramMb: 15000, parkable: false },
    }),
    go: true,
    place: 'ram',
  },
  {
    name: 'no RAM for the part',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'vram' },
    snapshot: snap({ gpu: { totalMb: 24576, freeMb: 23900 }, ram: { freeMb: 1000 } }),
    go: false,
    note: 'no-ram',
    fixed: true,
    // the RAM's own figures: the part and its 2 GB headroom against the RAM free, not the 23 900 MB of VRAM
    figures: { needMb: DIFFUSION_MB + 2048, freeMb: 1000 },
  },
  {
    name: 'a part already in RAM asks for no RAM to move up',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'vram', inRam: true },
    snapshot: snap({ gpu: { totalMb: 24576, freeMb: 23900 }, ram: { freeMb: 100 } }),
    go: true,
    place: 'vram',
  },
  {
    name: 'to RAM only: the RAM rule',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'ram' },
    snapshot: snap(),
    go: true,
    place: 'ram',
  },
  {
    name: 'placed ram that RAM cannot take is refused as a fixed place; auto only waits',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'ram' },
    snapshot: snap({ ram: { freeMb: 1000 } }),
    go: false,
    note: 'no-ram',
    fixed: true,
    place: 'ram',
  },
  {
    name: 'auto with no RAM for the part is refused without the fixed mark',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'auto' },
    snapshot: snap({ ram: { freeMb: 1000 } }),
    go: false,
    note: 'no-ram',
  },
  {
    name: 'the LLM fits the free VRAM',
    request: { kind: 'llm', needMb: 15000, device: 'gpu' },
    snapshot: snap({ gpu: { totalMb: 24576, freeMb: 23900 } }),
    go: true,
  },
  {
    name: 'the LLM steps the fewest largest parts out',
    request: { kind: 'llm', needMb: 10000, device: 'gpu' },
    snapshot: snap({
      ours: [
        idle('A', 3000, 'a:0123456789abcdef'),
        idle('B', 5000, 'b:0123456789abcdef'),
        idle('C', 1000, 'c:0123456789abcdef'),
      ],
    }),
    go: true,
    offload: ['b:0123456789abcdef', 'a:0123456789abcdef'],
  },
  {
    name: 'the LLM refused by other programs',
    request: { kind: 'llm', needMb: 10000, device: 'gpu' },
    snapshot: snap(),
    go: false,
    holders: ['others'],
  },
  {
    name: 'a job gate asks max(floor, work); other programs hold the lack, so nothing the studio frees makes it',
    request: { kind: 'gate', floorMb: 4096, workMb: 1536 },
    snapshot: snap({ gpu: { totalMb: 24576, freeMb: 3000 } }),
    go: false,
    note: 'no-fit',
    holders: ['others'],
  },
  {
    name: 'a gate short by no more than the helper holds waits for the helper, with no no-fit',
    request: { kind: 'gate', floorMb: 4096, workMb: 1536 },
    snapshot: snap({
      gpu: { totalMb: 24576, freeMb: 3000 },
      llm: { name: 'gemma', vramMb: 4588, parkable: false },
    }),
    go: false,
    holders: ['others', 'llm'],
  },
  {
    name: "a gate counts the engine's allocator cache as free, as the engine does",
    request: { kind: 'gate', floorMb: 4096, workMb: 1536 },
    snapshot: snap({ gpu: { totalMb: 24576, freeMb: 3000 }, engineMb: 2000, engineCacheMb: 1200 }),
    go: true,
    figures: { needMb: 4096, freeMb: 4200 },
  },
  {
    name: 'a cut-out needs its 3 GB of work',
    request: { kind: 'gate', floorMb: 1536, workMb: 3072 },
    snapshot: snap({
      gpu: { totalMb: 24576, freeMb: 2000 },
      ours: [
        {
          key: 'diffusion:0123456789abcdef',
          name: 'Qwen-Image',
          vramMb: 5000,
          sizeMb: 13571,
          inUse: true,
          placement: 'auto',
        },
      ],
    }),
    go: false,
    note: 'no-fit',
    holders: ['others', 'ours'],
  },
  {
    name: 'a frame whose largest part is wholly on the card needs only its working room beside it, not the floor',
    request: { kind: 'gate', floorMb: 4096, workMb: 1536 },
    snapshot: snap({
      gpu: { totalMb: 24576, freeMb: 2000 },
      ours: [{ ...idle('Qwen-Image', 13571, 'diffusion:0123456789abcdef'), inUse: true }],
    }),
    go: true,
    figures: { needMb: 1536, freeMb: 2000 },
  },
  {
    name: 'a frame whose largest part still has to load keeps the floor',
    request: { kind: 'gate', floorMb: 4096, workMb: 1536 },
    snapshot: snap({
      gpu: { totalMb: 24576, freeMb: 2000 },
      ours: [
        { ...idle('Qwen-Image', 5000, 'diffusion:0123456789abcdef'), sizeMb: 13571, inUse: true },
      ],
    }),
    go: false,
    note: 'no-fit',
    figures: { needMb: 4096, freeMb: 2000 },
  },
  {
    name: 'a frame whose own encoder fills the VRAM goes: the engine moves it aside for the diffusion stage',
    request: { kind: 'gate', floorMb: 4096, workMb: 1536 },
    snapshot: snap({
      gpu: { totalMb: 24576, freeMb: 500 },
      ours: [
        { ...idle('Qwen-Image', 13571, 'diffusion:0123456789abcdef', 'vram'), inUse: true },
        { ...idle('qwen3vl', 8918, 'textEncoder:0123456789abcdef', 'vram'), inUse: true },
        { ...idle('vae', 644, 'vae:0123456789abcdef', 'vram'), inUse: true },
      ],
    }),
    go: true,
  },
  {
    name: 'no reading: a vram load still goes, the engine places it',
    request: { kind: 'engine', needMb: DIFFUSION_MB, to: 'vram' },
    snapshot: snap({ gpu: null }),
    go: true,
    note: 'no-reading',
    place: 'vram',
  },
];

/** A row that names the room's figures gets them checked. */
const expectFigures = (row: Row, room: Room): void => {
  if (row.figures !== undefined) {
    expect({ name: row.name, room }).toMatchObject({ name: row.name, room: row.figures });
  }
};

describe('decideRoom', () => {
  it('judges every room by its numbers, and the submit offer', () => {
    for (const row of ROWS) {
      const verdict = decideRoom(row.request, row.snapshot);
      expect({ name: row.name, go: verdict.go, note: verdict.room.note }).toEqual({
        name: row.name,
        go: row.go,
        note: row.note,
      });
      if (row.holders !== undefined) {
        expect({
          name: row.name,
          holders: verdict.room.holders.map((holder) => holder.who),
        }).toEqual({
          name: row.name,
          holders: row.holders,
        });
      }
      expect({ name: row.name, fixed: verdict.room.fixed === true }).toEqual({
        name: row.name,
        fixed: row.fixed ?? false,
      });
      expectFigures(row, verdict.room);
      expect({ name: row.name, offload: verdict.offload }).toEqual({
        name: row.name,
        offload: row.offload ?? [],
      });
      expect({ name: row.name, park: verdict.parkLlm, place: verdict.place }).toEqual({
        name: row.name,
        park: row.park ?? false,
        place: row.place,
      });
    }

    // the submit offer: the parts load when RAM has room for them (the studio places them), else none
    expect(submitOffer(DIFFUSION_MB, snap()).offer).toBe('vram');
    expect(submitOffer(DIFFUSION_MB, snap({ ram: { freeMb: 4000 } })).offer).toBe('none');
  });
});

describe('shouldParkHelper', () => {
  const GATE = { floorMb: 4096, workMb: 1536 };
  // gemma 12B Q6_K 10.7 GB parkable in VRAM beside a Qwen-Image frame on the 24 GB card
  const helper = { name: 'gemma', vramMb: 10956, parkable: true };
  const frame = (sizeMb: number, vramMb: number) => ({
    ...idle('Qwen-Image', vramMb, 'diffusion:0123456789abcdef'),
    sizeMb,
    inUse: true,
  });

  it("parks for the user's 13.5 GB frame that would split beside the helper, not for a small one, a helper that is not auto, or when parking does not help", () => {
    const at = (freeMb: number, part: ReturnType<typeof frame>, llm = helper) =>
      shouldParkHelper(
        GATE,
        snap({ gpu: { totalMb: 24576, freeMb }, ours: [part], llm, foreign: [] }),
      );
    expect(at(8000, frame(13824, 4900))).toBe(true); // 12.9 GB beside the helper < 15.4 GB; 23.9 GB without it
    expect(at(6500, frame(6920, 6920))).toBe(false); // 8.4 GB needed, 13.4 GB beside the helper
    expect(at(8000, frame(13824, 4900), { ...helper, parkable: false })).toBe(false);
    // other programs hold the card: even without the helper the gate stays short, the helper stays
    expect(at(1000, frame(1000, 0), { ...helper, vramMb: 1000 })).toBe(false);
    // the gate's own 4 GB short for a part still to load, and the helper's VRAM covers it: the old rule still parks
    expect(at(2000, frame(1000, 0))).toBe(true);
  });

  it('counts the encoder a fix run left on the card as held, not free: the helper parks for the diffusion model that follows', () => {
    // 24 GB card: the helper 4588 MB and the job's 6019 MB encoder on it, about 12 GB free, Qwen-Image 13 571 MB in RAM
    const encoder = {
      ...idle('encoder', 6019, 'textEncoder:0123456789abcdef', 'vram'),
      inUse: true,
    };
    const diffusion = {
      ...idle('Qwen-Image', 0, 'diffusion:0123456789abcdef'),
      sizeMb: 13571,
      inUse: true,
    };
    const llm = { name: 'gemma', vramMb: 4588, parkable: true };
    const at = (placement: 'auto' | 'vram', helper = llm) =>
      snap({
        gpu: { totalMb: 24576, freeMb: 12000 },
        ours: [encoder, { ...diffusion, placement }],
        llm: helper,
        foreign: [],
      });
    expect(shouldParkHelper(GATE, at('auto'))).toBe(true);
    // a helper that is not the studio's to park: the frame would not fit, and a place fixed to VRAM fails at once
    expect(frameFixedRefusal(at('vram', { ...llm, parkable: false }))).toMatchObject({
      name: 'Qwen-Image',
      room: { fixed: true, note: 'no-vram' },
    });
    // the same place with the helper parkable fits, and an `auto` place never fails: it splits
    expect(frameFixedRefusal(at('vram'))).toBeUndefined();
    expect(frameFixedRefusal(at('auto', { ...llm, parkable: false }))).toBeUndefined();
  });
});
