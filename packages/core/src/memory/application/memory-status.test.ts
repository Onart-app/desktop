import { MEMORY_PROCESS_LIST_MAX, ModelMemorySchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  chosenDiffusion,
  EMPTY_GPU,
  fakeProcess,
  QWEN_IDLE_GPU,
  settle,
} from '../testing/index.ts';
import { makeServiceWorld as makeWorld } from '../testing/service-world.ts';
import { actCause } from '../domain/causes.ts';

const ALPHA = 'diffusion:aaaaaaaaaaaaaaaa';

/** The `memory.changed` events the world's bus has kept. */
const changes = (world: ReturnType<typeof makeWorld>) =>
  world.events.events.filter((event) => event.type === 'memory.changed');

describe('the status names who holds the VRAM, in the shape of a refusal’s room', () => {
  it('lists the other programs by name, then our parts, and the figure of the others is the same', async () => {
    const world = makeWorld({ gpu: EMPTY_GPU, sizesMb: { [ALPHA]: 6920 } });
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    await world.service.load({
      keys: [ALPHA],
      to: 'vram',
      cause: actCause('user', '2026-10-24T10:00:00.000Z'),
    });
    await settle();
    world.gpu.reading = QWEN_IDLE_GPU; // the card as the user's: the helper's server and our part on it
    const held = (await world.service.status({ fresh: true })).gpu;
    // our part is in the used memory: the others hold what is left of it
    expect(held?.holders.map((holder) => [holder.who, holder.mb])).toEqual([
      ['others', 13_256],
      ['ours', 6920],
    ]);
    expect(held?.othersMb).toBe(13_256);

    const empty = makeWorld({ gpu: QWEN_IDLE_GPU });
    const idle = (await empty.service.status()).gpu;
    // 24 576 total, 4 400 free: 20 176 are in use, by the program the GPU names
    expect(idle?.holders).toEqual([{ who: 'others', mb: 20_176, names: ['llama-server.exe'] }]);
    expect(idle?.othersMb).toBe(20_176);
  });

  it('lists nobody when nothing holds the VRAM', async () => {
    const world = makeWorld({
      gpu: { ...QWEN_IDLE_GPU, freeMb: QWEN_IDLE_GPU.totalMb, foreign: [] },
    });

    expect((await world.service.status()).gpu?.holders).toEqual([]);
  });
});

describe('the status names why there is no engine to start, from the environment’s state alone', () => {
  it('says it for a stopped or failed engine of an environment that is not installed, being installed or failed', async () => {
    const world = makeWorld({});
    expect((await world.service.status()).engine).toBeNull();

    world.service.setInstall('not-installed');
    expect((await world.service.status()).engine).toEqual({
      state: 'stopped',
      absent: 'not-installed',
      alert: null,
    });
    world.service.setInstall('installing');
    expect((await world.service.status()).engine?.absent).toBe('installing');
    world.service.setEngine({ state: 'failed' });
    world.service.setInstall('failed');
    expect((await world.service.status()).engine).toMatchObject({
      state: 'failed',
      absent: 'failed',
    });
  });

  it('says nothing for an installed environment, an engine that is up or on its way', async () => {
    const world = makeWorld({});
    world.service.setInstall('not-installed');
    world.service.setEngine({ state: 'ready' });
    expect((await world.service.status()).engine?.absent).toBeNull();
    world.service.setEngine({ state: 'starting' });
    expect((await world.service.status()).engine?.absent).toBeNull();

    world.service.setEngine({ state: 'stopped' });
    world.service.setInstall('installed');
    expect((await world.service.status()).engine?.absent).toBeNull();
    world.service.setInstall('needs-sync');
    expect((await world.service.status()).engine?.absent).toBeNull();
  });

  it('announces a change of the reason, and only a change', () => {
    const world = makeWorld({});

    world.service.setInstall('not-installed');
    expect(changes(world)).toHaveLength(1);
    world.service.setInstall('not-installed');
    expect(changes(world)).toHaveLength(1);
    world.service.setInstall('installing');
    expect(changes(world)).toHaveLength(2);
    world.service.setInstall('installed');
    expect(changes(world)).toHaveLength(3);
    // installed to needs-sync: no reason before, none after
    world.service.setInstall('needs-sync');
    expect(changes(world)).toHaveLength(3);
  });
});

describe('the status counts the RAM the studio’s own processes hold', () => {
  const reading = {
    at: '2026-10-24T10:00:00.000Z',
    samples: [
      {
        pid: 100,
        parentPid: 1,
        startedAt: '2026-10-24T09:00:00.000Z',
        privateMb: 450,
        name: 'node.exe',
      },
    ],
    roots: [{ pid: 100, startedAt: null }],
  };

  it('is above 0 with no model loaded, and a model held in RAM stays told inside it', async () => {
    const world = makeWorld({ sizesMb: { [ALPHA]: 6920 } });
    world.processes.reading = reading;

    const idle = (await world.service.status()).ram;
    expect(idle).toMatchObject({ onartMb: 450, modelsMb: 0, oursFrom: 'processes' });

    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    await world.service.load({
      keys: [ALPHA],
      to: 'ram',
      cause: actCause('user', '2026-10-24T10:00:00.000Z'),
    });
    await settle();
    const held = (await world.service.status({ fresh: true })).ram;
    expect(held?.modelsMb).toBe(6920);
    expect(held?.onartMb).toBeGreaterThanOrEqual(6920);
    expect(held?.oursFrom).toBe('processes');
  });

  it('falls back to the models’ share alone when the process table gives nothing', async () => {
    const world = makeWorld({});

    expect((await world.service.status()).ram).toMatchObject({
      onartMb: 0,
      oursFrom: 'models',
      processes: [],
    });
  });
});

describe('the status stamps each part out of memory with the verdict of a load per place (`fit`)', () => {
  const BETA = 'diffusion:bbbbbbbbbbbbbbbb';
  const lead = actCause('user', '2026-10-24T10:00:00.000Z');
  const fitOfPart = async (world: ReturnType<typeof makeWorld>, key: string) =>
    (await world.service.status({ fresh: true })).parts.find((part) => part.key === key)?.fit;

  it('says no for both places when RAM lacks the part and its headroom; with RAM, VRAM only when the card has the room (a fixed place is never split)', async () => {
    const tight = makeWorld({
      gpu: QWEN_IDLE_GPU,
      ram: { totalMb: 65_536, freeMb: 3000 },
      sizesMb: { [ALPHA]: 6920 },
    });
    tight.service.choose([chosenDiffusion(ALPHA, 6920)]);
    expect(await fitOfPart(tight, ALPHA)).toEqual({ vram: false, ram: false });

    const roomy = makeWorld({
      gpu: QWEN_IDLE_GPU,
      ram: { totalMb: 65_536, freeMb: 20_000 },
      sizesMb: { [ALPHA]: 6920 },
    });
    roomy.service.choose([chosenDiffusion(ALPHA, 6920)]);
    expect(await fitOfPart(roomy, ALPHA)).toEqual({ vram: false, ram: true }); // others hold the card

    const free = makeWorld({
      gpu: EMPTY_GPU,
      ram: { totalMb: 65_536, freeMb: 20_000 },
      sizesMb: { [ALPHA]: 6920 },
    });
    free.service.choose([chosenDiffusion(ALPHA, 6920)]);
    expect(await fitOfPart(free, ALPHA)).toEqual({ vram: true, ram: true });
  });

  it('counts the held parts of an «Автоматично» type that a load may release, and not those of a manual type', async () => {
    const stamp = async (auto: boolean) => {
      const world = makeWorld({
        gpu: { ...QWEN_IDLE_GPU, freeMb: 2000, foreign: [] },
        sizesMb: { [ALPHA]: 1000, [BETA]: 1000 },
      });
      world.service.choose([
        { ...chosenDiffusion(ALPHA, 1000), auto },
        { ...chosenDiffusion(BETA, 1000), auto },
      ]);
      await world.service.load({ keys: [ALPHA], to: 'auto', cause: lead });
      await settle();
      world.ram.reading = { totalMb: 65_536, freeMb: 2500 };
      return fitOfPart(world, BETA);
    };
    expect(await stamp(true)).toEqual({ vram: true, ram: true });
    expect(await stamp(false)).toEqual({ vram: false, ram: false });
  });

  it('leaves the verdict out for a part the engine holds', async () => {
    const world = makeWorld({ gpu: EMPTY_GPU, sizesMb: { [ALPHA]: 6920 } });
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: lead });
    await settle();
    expect(await fitOfPart(world, ALPHA)).toBeUndefined();
  });
});

describe('a load in progress counts what it has taken (the studio’s own memory, while it loads)', () => {
  const MIB = 1024 * 1024;
  const lead = actCause('user', '2026-10-24T10:00:00.000Z');
  const table = (...samples: ReturnType<typeof fakeProcess>[]) => ({
    at: '2026-10-24T10:00:00.000Z',
    samples,
    roots: [{ pid: 100, startedAt: null }],
  });

  it('grows the helper’s VRAM reading by reading while it starts, and names none of our own processes among the others', async () => {
    // other programs hold 1 000 MiB; the helper's start began with 23 576 MiB free
    const world = makeWorld({
      gpu: { ...QWEN_IDLE_GPU, freeMb: 23_576, foreign: [{ pid: 200, name: 'llama-server.exe' }] },
    });
    world.processes.reading = table(
      fakeProcess(100, 1, 'node.exe', 400),
      fakeProcess(200, 100, 'llama-server.exe', 600),
    );
    world.llm.state = 'starting';
    world.llm.freeBeforeMb = 23_576;

    const seen: { onart: number; others: number }[] = [];
    for (const free of [22_000, 20_500, 19_000]) {
      world.gpu.reading = {
        ...QWEN_IDLE_GPU,
        freeMb: free,
        foreign: [{ pid: 200, name: 'llama-server.exe' }],
      };
      const gpu = (await world.service.status({ fresh: true })).gpu;
      seen.push({ onart: gpu?.onartMb ?? -1, others: gpu?.othersMb ?? -1 });
      expect(gpu?.foreign).toEqual([]);
    }
    expect(seen.map((one) => one.onart)).toEqual([1576, 3076, 4576]);
    expect(seen.map((one) => one.others)).toEqual([1000, 1000, 1000]);
  });

  it('keeps the engine’s share and shows the part’s progress through a reading the engine does not answer', async () => {
    const world = makeWorld({ sizesMb: { [ALPHA]: 13_200 } });
    world.service.choose([chosenDiffusion(ALPHA, 13_200)]);
    world.service.setEngine({ state: 'ready' });
    world.engine.hold = () => new Promise<void>(() => undefined); // the load never ends in this test
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: lead });
    await settle();

    const read = async () => {
      const status = await world.service.status({ fresh: true });
      return {
        onart: status.gpu?.onartMb,
        loading: status.parts.find((part) => part.key === ALPHA)?.loading,
      };
    };
    world.engine.reservedBytes = 2500 * MIB;
    world.engine.loading = {
      key: ALPHA,
      phase: 'vram',
      doneBytes: 2000 * MIB,
      sizeBytes: 13_200 * MIB,
    };
    expect(await read()).toMatchObject({ onart: 2500, loading: { phase: 'vram', doneMb: 2000 } });
    world.engine.reservedBytes = 4500 * MIB;
    world.engine.loading = {
      key: ALPHA,
      phase: 'vram',
      doneBytes: 4000 * MIB,
      sizeBytes: 13_200 * MIB,
    };
    expect(await read()).toMatchObject({ onart: 4500, loading: { phase: 'vram', doneMb: 4000 } });

    world.engine.silent = true; // the route is slow under the load: no reply
    expect(await read()).toMatchObject({ onart: 4500, loading: { phase: 'vram', doneMb: 4000 } });

    world.service.setEngine({ state: 'stopped' }); // the engine is gone: its share goes with it
    expect((await read()).onart).toBe(0);
  });

  it('counts the helper’s mapped weights as Onart’s RAM, not the others’', async () => {
    const world = makeWorld({ ram: { totalMb: 65_536, freeMb: 25_536 } });
    world.processes.reading = {
      ...table(
        { ...fakeProcess(100, 1, 'llama-server.exe', 600), workingMb: 4100 },
        fakeProcess(900, 1, 'chrome.exe', 20_000),
      ),
      roots: [{ pid: 100, startedAt: null }],
    };

    const ram = (await world.service.status()).ram;
    expect(ram?.onartMb).toBe(4100);
    expect(ram?.othersMb).toBe(40_000 - 4100);
  });
});

describe('the status lists the programs by their memory, bounded', () => {
  const table = (...samples: ReturnType<typeof fakeProcess>[]) => ({
    at: '2026-10-24T10:00:00.000Z',
    samples,
    roots: [{ pid: 100, startedAt: null }],
  });

  it('lists the other programs’ private sets biggest first, never ours, at most 200, and passes the contract', async () => {
    const world = makeWorld({ ram: { totalMb: 65_536, freeMb: 20_000 } });
    const crowd = Array.from({ length: 250 }, (_, index) =>
      fakeProcess(1000 + index, 1, `app${String(index)}.exe`, 10 + index),
    );
    world.processes.reading = table(
      fakeProcess(100, 1, 'node.exe', 500),
      fakeProcess(101, 100, 'llama-server.exe', 300),
      fakeProcess(999, 1, 'idle.exe', 0.2),
      ...crowd,
    );

    const status = await world.service.status();
    const others = status.ram?.others ?? [];

    expect(others).toHaveLength(MEMORY_PROCESS_LIST_MAX);
    expect(others[0]).toEqual({ pid: 1249, name: 'app249.exe', mb: 259 });
    expect(others.map((row) => row.mb)).toEqual(
      [...others.map((row) => row.mb)].sort((a, b) => b - a),
    );
    expect(others.some((row) => [100, 101, 999].includes(row.pid))).toBe(false);
    expect(ModelMemorySchema.safeParse(status).success).toBe(true);
  });

  it('lists no other programs without a process table', async () => {
    const world = makeWorld({ ram: { totalMb: 65_536, freeMb: 20_000 } });

    expect((await world.service.status()).ram?.others).toEqual([]);
  });

  it('gives each program on the card its VRAM: the OS counter where it counted, else nvidia-smi’s figure, else none; biggest first, at most 200', async () => {
    const apps = Array.from({ length: 250 }, (_, index) => ({
      pid: 2000 + index,
      name: `card${String(index)}.exe`,
    }));
    const world = makeWorld({});
    world.processes.reading = table(
      fakeProcess(100, 1, 'node.exe', 500),
      { ...fakeProcess(300, 1, 'figma.exe', 800), vramMb: 5648.4 },
      { ...fakeProcess(302, 1, 'dwm.exe', 100), vramMb: 0 },
    );
    world.gpu.reading = {
      ...QWEN_IDLE_GPU,
      foreign: [
        { pid: 300, name: 'figma.exe' }, // counted by the OS (WDDM: nvidia-smi prints none)
        { pid: 301, name: 'trainer', mb: 1200 }, // a Linux driver's figure, no counter
        { pid: 302, name: 'dwm.exe' }, // listed, counted at nothing
        { pid: 100, name: 'node.exe' }, // ours
        ...apps,
      ],
    };

    const status = await world.service.status({ fresh: true });
    const foreign = status.gpu?.foreign ?? [];

    expect(foreign).toHaveLength(MEMORY_PROCESS_LIST_MAX);
    expect(foreign.slice(0, 4)).toEqual([
      { pid: 300, name: 'figma.exe', mb: 5648 },
      { pid: 301, name: 'trainer', mb: 1200 },
      { pid: 302, name: 'dwm.exe', mb: 0 },
      { pid: 2000, name: 'card0.exe' },
    ]);
    expect(foreign.some((row) => row.pid === 100)).toBe(false);
    expect(ModelMemorySchema.safeParse(status).success).toBe(true);
  });

  it('adds a program the OS counter sees with a figure that nvidia-smi does not list, never ours or one that holds nothing', async () => {
    const world = makeWorld({});
    // a counter answer as the PC gave it: the window manager holds 2 608 MB and nvidia-smi never names it
    world.processes.reading = table(
      fakeProcess(100, 1, 'node.exe', 500),
      { ...fakeProcess(101, 100, 'llama-server.exe', 300), vramMb: 9000 },
      { ...fakeProcess(300, 1, 'Figma.exe', 800), vramMb: 5648 },
      { ...fakeProcess(400, 1, 'dwm.exe', 100), vramMb: 2608.3 },
      { ...fakeProcess(401, 1, 'Telegram.exe', 100), vramMb: 115 },
      { ...fakeProcess(402, 1, 'idle.exe', 10), vramMb: 0 },
      fakeProcess(403, 1, 'unread.exe', 10),
    );
    world.gpu.reading = { ...QWEN_IDLE_GPU, foreign: [{ pid: 300, name: 'Figma.exe' }] };

    const foreign = (await world.service.status({ fresh: true })).gpu?.foreign;

    expect(foreign).toEqual([
      { pid: 300, name: 'Figma.exe', mb: 5648 },
      { pid: 400, name: 'dwm.exe', mb: 2608 },
      { pid: 401, name: 'Telegram.exe', mb: 115 },
    ]);
  });
});
