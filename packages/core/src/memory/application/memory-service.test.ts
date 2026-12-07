import { describe, expect, it } from 'vitest';

import { actCause } from '../domain/causes.ts';
import { chosenDiffusion, EMPTY_GPU, makeFakeTurn, settle } from '../testing/index.ts';
import {
  makeServiceWorld as makeWorld,
  SERVICE_WORLD_START as START,
} from '../testing/service-world.ts';

import { RING_SIZE } from './part-table.ts';

import type { GpuTurn } from './ports.ts';
import type { MemoryService } from './memory-service.ts';
import type { MemoryPartKey } from '@onart/contracts';

const MINUTE = 60_000;
const AT = START;
const ALPHA = 'diffusion:aaaaaaaaaaaaaaaa';
const BETA = 'diffusion:bbbbbbbbbbbbbbbb';
const CONTROL = 'controlNet:cccccccccccccccc';

/** The engine-exit alert of the service's status now, or `null`. */
const alertOf = async (service: MemoryService) => (await service.status()).engine?.alert ?? null;

describe('memory service', () => {
  it('steps an idle part to RAM and then out, and never moves a part a queued job needs', async () => {
    const world = makeWorld({ idle: { toRam: 10, out: 30 } });
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    await world.service.load({ keys: [ALPHA, BETA], to: 'auto', cause: actCause('user', AT) });
    await settle();
    world.demand.setNeeded([BETA]);

    world.advance(10 * MINUTE);
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]);

    world.advance(20 * MINUTE);
    await settle();
    expect(world.engine.calls.releases).toEqual([ALPHA]);
    expect(world.engine.held.has(BETA)).toBe(true);
    // BETA is still held, so the engine process stays up.
    expect(world.stops()).toBe(0);

    // Once no job needs BETA, its idle step 2 leaves no engine part held, and the engine process stops.
    world.demand.setNeeded([]);
    world.advance(1000);
    await settle();
    expect(world.engine.calls.releases).toEqual([ALPHA, BETA]);
    expect(world.stops()).toBe(1);

    // Nothing is left to idle: the timer stops once the transition it followed is confirmed.
    world.advance(1000);
    await settle();
    expect(world.timers.pending()).toBe(0);
  });

  it('a part fixed in a place is never stepped to RAM by idle, only out; «Авто» is', async () => {
    const world = makeWorld({ idle: { toRam: 10, out: 30 } });
    world.config.setPlace(ALPHA, 'vram');
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    await world.service.load({ keys: [ALPHA, BETA], cause: actCause('user', AT) });
    await settle();

    world.advance(10 * MINUTE);
    await settle();
    expect(world.engine.calls.offloads).toEqual([BETA]); // «Авто» goes down, the fixed `vram` stays
    world.advance(20 * MINUTE);
    await settle();
    expect(world.engine.calls.releases).toEqual(expect.arrayContaining([ALPHA, BETA]));
  });

  it('shows an absent part waiting while its act waits outside the lane, takes a cancel to the act, and lets the act load it afterwards', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    const stateOfAlpha = async () =>
      (await world.service.status()).parts.find((part) => part.key === ALPHA)?.state;
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    expect(await stateOfAlpha()).toBe('waiting');
    // a waiting part is not read back as absent, and a cancel (`memory.cancel`) reaches the act that waits
    await world.service.status({ fresh: true });
    expect(await stateOfAlpha()).toBe('waiting');
    expect(world.service.cancel(ALPHA)).toBe(true);
    expect(world.turn.waiting()).toBe(0);

    expect(await stateOfAlpha()).toBe('absent');
    expect(world.service.cancel(ALPHA)).toBe(false);
    world.turn.endHold();
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    await settle();
    expect(await stateOfAlpha()).toBe('loaded');
    expect(world.engine.held.has(ALPHA)).toBe(true);
  });

  it('a load takes a part an act only waits for, and the waiting act then finds it held', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'auto', cause: actCause('user', AT) });
    const auto = await world.service.load({
      keys: [ALPHA],
      to: 'auto',
      cause: actCause('auto', AT),
    });
    expect(auto.started).toEqual([ALPHA]);
    await settle();
    world.turn.endHold();
    await settle();
    expect(world.engine.calls.holds).toEqual([ALPHA]);
    expect(world.engine.held.has(ALPHA)).toBe(true);
  });

  it('a cancel takes off every act that waits for the part, as well as the load that runs', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    expect(world.service.cancel(ALPHA)).toBe(true);
    expect(world.turn.waiting()).toBe(0);
    world.turn.endHold();
    await settle();
    expect(world.engine.held.has(ALPHA)).toBe(false);
  });

  it('keeps the last 20 transitions and each part’s last 3, and under «Автоматично» an absent part drops the cause that only names who unloaded it', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    for (let round = 0; round < 13; round += 1) {
      await world.service.load({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
      await settle();
      await world.service.unload({
        keys: [ALPHA],
        to: 'none',
        cause: actCause('agent', AT, 'Claude'),
      });
      await settle();
    }

    const status = await world.service.status();
    expect(status.transitions).toHaveLength(RING_SIZE);
    const recent = world.service.recent(ALPHA);
    expect(recent).toHaveLength(3);
    expect(recent.at(-1)).toMatchObject({ to: 'absent', cause: { kind: 'agent', by: 'Claude' } });
    expect(world.service.recent(BETA as MemoryPartKey)).toHaveLength(0);

    // the unload by an agent is shown in manual mode; once the type loads by itself the row reads «автоматично» instead
    expect(status.parts.find((part) => part.key === ALPHA)?.cause).toMatchObject({ kind: 'agent' });
    world.service.choose([{ ...chosenDiffusion(ALPHA, 6920), auto: true }]);
    const auto = (await world.service.status()).parts.find((part) => part.key === ALPHA);
    expect(auto).toMatchObject({ state: 'absent', auto: true });
    expect(auto?.cause).toBeUndefined();
  });

  it('sets the engine-exit alert when a job needs a part the exit took, counts the waiting jobs live, and drops it at the next load or after 10 minutes', async () => {
    const { service, engine, demand, advance } = makeWorld({});
    service.choose([chosenDiffusion(ALPHA, 6920)]);
    const lead = actCause('user', AT);
    await service.load({ keys: [ALPHA], to: 'vram', cause: lead });
    await settle();

    // nothing needs the part: a stop of the engine tells nothing
    service.engineStopped('stop');
    engine.held.clear(); // the engine process is gone: its next reading holds nothing
    expect(await alertOf(service)).toBeNull();

    await service.load({ keys: [ALPHA], to: 'vram', cause: lead });
    await settle();
    demand.setNeeded([ALPHA]);
    demand.setWaiting(3);
    service.engineStopped('crash');
    engine.held.clear();
    const exited = await service.status();
    expect(exited.parts.find((part) => part.key === ALPHA)).toMatchObject({
      state: 'absent',
      cause: { kind: 'engine-exit', by: 'crash' },
    });
    expect(exited.engine).toMatchObject({ alert: { by: 'crash', at: AT, waiting: 3 } });
    // the panel chooses another model: the part the waiting jobs need stays listed for «Завантажити потрібне»
    service.choose([chosenDiffusion(BETA, 6920)]);
    expect((await service.status()).parts.find((part) => part.key === ALPHA)).toMatchObject({
      chosen: false,
      state: 'absent',
      neededBy: 1,
    });
    service.choose([chosenDiffusion(ALPHA, 6920)]);
    demand.setWaiting(1); // the count is read at each status, not kept
    expect(await alertOf(service)).toMatchObject({ waiting: 1 });
    demand.setWaiting(0); // the queue was cleared: no row offers a load of nothing
    expect(await alertOf(service)).toBeNull();
    demand.setWaiting(1);

    // the next load ends it; so do 10 minutes without one
    await service.load({ keys: [ALPHA], to: 'ram', cause: lead });
    await settle();
    expect(await alertOf(service)).toBeNull();
    service.engineStopped('cuda');
    engine.held.clear();
    expect(await alertOf(service)).toMatchObject({ by: 'cuda' });
    advance(11 * MINUTE);
    expect(await alertOf(service)).toBeNull();
  });
});

describe('a part of a role the studio has no word for', () => {
  it('joins the table with the role its key starts with, and a part with no patcher to move sits in RAM only, whoever chooses it', async () => {
    const world = makeWorld({});
    world.engine.held.set(CONTROL, {
      key: CONTROL,
      class: 'ControlNetLoader',
      sizeBytes: 5 * 1024 * 1024,
      vramBytes: 0,
      rests: true,
    });

    const joined = (await world.service.status({ fresh: true })).parts.find(
      (part) => part.key === CONTROL,
    );
    expect(joined).toMatchObject({ role: 'controlNet', device: 'cpu', state: 'loaded' });

    // a model then names it: its descriptor says the card, the engine's word that it rests stays
    world.service.choose([
      {
        spec: { key: CONTROL, role: 'controlNet', class: 'ControlNetLoader' },
        name: 'canny',
        models: ['qwen-image-2-1'],
        device: 'gpu',
        sizeMb: 5,
        sizeFrom: 'file',
        auto: false,
      },
    ]);
    // released, no reading says it rests any more: only the table's memory of it keeps the card out of its places
    world.engine.held.delete(CONTROL);
    const chosen = (await world.service.status({ fresh: true })).parts.find(
      (part) => part.key === CONTROL,
    );
    expect(chosen).toMatchObject({ chosen: true, device: 'cpu', state: 'absent', where: 'ram' });
  });
});

describe('a resting part the engine cannot size', () => {
  it('reads its file’s size while the engine reports 0, and the engine’s own figure once it reports one', async () => {
    const world = makeWorld({});
    world.service.choose([
      {
        spec: { key: CONTROL, role: 'controlNet', class: 'ControlNetLoader' },
        name: 'remover',
        models: [],
        device: 'cpu',
        sizeMb: 1003,
        sizeFrom: 'file',
        auto: false,
      },
    ]);
    world.engine.held.set(CONTROL, {
      key: CONTROL,
      class: 'ControlNetLoader',
      sizeBytes: 0,
      vramBytes: 0,
      rests: true,
    });
    const held = (await world.service.status({ fresh: true })).parts.find(
      (part) => part.key === CONTROL,
    );
    expect(held).toMatchObject({
      state: 'loaded',
      place: 'ram',
      sizeMb: 1003,
      sizeFrom: 'file',
      ramMb: 1003,
    });

    world.engine.held.set(CONTROL, {
      key: CONTROL,
      class: 'ControlNetLoader',
      sizeBytes: 351 * 1024 * 1024,
      vramBytes: 0,
      rests: true,
    });
    const measured = (await world.service.status({ fresh: true })).parts.find(
      (part) => part.key === CONTROL,
    );
    expect(measured).toMatchObject({ sizeMb: 351, sizeFrom: 'memory', ramMb: 351 });
  });
});

describe('the helper’s load waits for its turn', () => {
  it('is not given up as unconfirmed after the engine’s 120 s: the lease waits behind a running frame, and the part reads loading until the server is up', async () => {
    const world = makeWorld({});
    world.service.choose([
      {
        spec: { key: 'llm', role: 'llm', class: 'llm' },
        name: 'gemma',
        models: [],
        device: 'gpu',
        auto: true,
        sizeMb: 10956,
        sizeFrom: 'estimate',
      },
    ]);
    let up: () => void = () => undefined;
    world.llm.load = () =>
      new Promise<void>((resolve) => {
        up = () => {
          world.llm.state = 'ready';
          world.llm.vramMb = 10956;
          resolve();
        };
      });
    await world.service.load({ keys: ['llm'], to: 'auto', cause: actCause('user', AT) });
    await settle();

    world.advance(130_000); // a 129 s frame holds the lane
    await settle();
    const waiting = (await world.service.status({ fresh: true })).parts.find(
      (p) => p.key === 'llm',
    );
    expect(waiting).toMatchObject({ state: 'loading' });

    up();
    await settle();
    const loaded = (await world.service.status({ fresh: true })).parts.find((p) => p.key === 'llm');
    expect(loaded).toMatchObject({ state: 'loaded', place: 'vram' });
  });
});

describe('a restart of the helper is the memory’s own load', () => {
  it('starts a held helper afresh on the lane, its row reads loading, and a cancel of that row stops the start', async () => {
    const world = makeWorld({ gpu: { ...EMPTY_GPU, freeMb: 23000, foreign: [] } });
    world.service.choose([
      {
        spec: { key: 'llm', role: 'llm', class: 'llm' },
        name: 'Qwen 3.8 27B',
        models: [],
        device: 'gpu',
        auto: true,
        sizeMb: 10600,
        sizeFrom: 'estimate',
      },
    ]);
    const helper = async () =>
      (await world.service.status({ fresh: true })).parts.find((part) => part.key === 'llm');
    await world.service.load({ keys: ['llm'], to: 'auto', cause: actCause('user', AT) });
    await settle();
    expect(await helper()).toMatchObject({ state: 'loaded' });

    let signal: AbortSignal | undefined;
    let restart: boolean | undefined;
    world.llm.load = (given, options) => {
      signal = given;
      restart = options?.restart;
      world.llm.state = 'starting'; // the old server has ended, the new one is coming up
      given.addEventListener('abort', () => {
        world.llm.state = 'stopped'; // a cancelled start ends its process
      });
      world.llm.vramMb = null;
      return new Promise<void>(() => undefined);
    };
    const result = await world.service.load({
      keys: ['llm'],
      to: 'auto',
      cause: actCause('user', AT),
      restart: true,
    });
    await settle();
    expect(result).toMatchObject({ started: ['llm'], refused: [] });
    expect(restart).toBe(true);
    expect(await helper()).toMatchObject({ state: 'loading' });

    expect(world.service.cancel('llm')).toBe(true);
    await settle();
    expect(signal?.aborted).toBe(true);
    expect(await helper()).toMatchObject({ state: 'absent' });
  });
});

describe('making room before a load is best effort', () => {
  it('goes on to the load when the engine fails to step an auto part to RAM', async () => {
    const world = makeWorld({
      gpu: { ...EMPTY_GPU, freeMb: 20000, foreign: [] },
      sizesMb: { [ALPHA]: 5000, [BETA]: 6920 },
    });
    world.service.choose([chosenDiffusion(ALPHA, 5000), chosenDiffusion(BETA, 6920)]);
    await world.service.load({ keys: [ALPHA], to: 'auto', cause: actCause('user', AT) });
    await settle();
    world.gpu.reading = { ...EMPTY_GPU, freeMb: 5000, foreign: [] }; // the card is full of ALPHA: stepping it would make the room
    world.engine.offload = () => Promise.reject(new Error('the engine refused the step'));

    await world.service.load({ keys: [BETA], to: 'vram', cause: actCause('user', AT) });
    await settle();

    const parts = (await world.service.status({ fresh: true })).parts;
    expect(world.engine.calls.holds).toContain(BETA); // the load ran: it says what fits
    expect(parts.find((part) => part.key === BETA)).toMatchObject({ state: 'loaded' });
  });
});

describe('the restorer keeps the parts freed while it works', () => {
  /** Both parts placed in RAM, brought up to VRAM by a job that needs both. */
  const broughtUp = async (world: ReturnType<typeof makeWorld>) => {
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    await world.service.load({ keys: [ALPHA, BETA], to: 'ram', cause: actCause('user', AT) });
    await settle();
    world.demand.setNeeded([ALPHA, BETA]);
    for (const key of [ALPHA, BETA]) {
      await world.engine.hold(
        [{ key, role: 'diffusion', class: 'UNETLoader' }],
        'vram',
        new AbortController().signal,
      );
    }
    await world.service.status({ fresh: true });
  };

  it('restores a part freed while another restore waits for its turn', async () => {
    const world = makeWorld({});
    await broughtUp(world);
    world.turn.hold(); // the first restore waits for the lane
    world.demand.setNeeded([ALPHA]); // BETA's job ended
    world.demand.setNeeded([]); // ALPHA's ended while the first restore is still there
    world.turn.endHold();
    await settle();
    await settle();

    expect([...world.engine.calls.offloads].sort()).toEqual([ALPHA, BETA]);
  });

  it('tries a part again at the next change of demand when its turn failed', async () => {
    const fake = makeFakeTurn();
    let failures = 1;
    const turn: GpuTurn = {
      ...fake,
      run: (act, options) => {
        if (failures > 0) {
          failures -= 1;
          return Promise.reject(new Error('the studio stopped'));
        }
        return fake.run(act, options);
      },
    };
    const world = makeWorld({ turn });
    await broughtUp(world);
    world.demand.setNeeded([ALPHA]); // BETA freed: the turn fails
    await settle();
    expect(world.engine.calls.offloads).toEqual([]);

    world.demand.setNeeded([]); // ALPHA freed: BETA comes with it
    await settle();
    await settle();

    expect([...world.engine.calls.offloads].sort()).toEqual([ALPHA, BETA]);
  });
});
