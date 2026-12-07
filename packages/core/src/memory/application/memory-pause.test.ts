import { describe, expect, it } from 'vitest';

import { actCause } from '../domain/causes.ts';
import { chosenDiffusion, EMPTY_GPU, settle } from '../testing/index.ts';
import { makeServiceWorld as makeWorld, SERVICE_WORLD_START } from '../testing/service-world.ts';

import type { LoadRequest } from './acts.ts';

const AT = SERVICE_WORLD_START;
const ALPHA = 'diffusion:aaaaaaaaaaaaaaaa';
const BETA = 'diffusion:bbbbbbbbbbbbbbbb';
const GAMMA = 'diffusion:cccccccccccccccc';

describe('a pause takes the loads off, and the user’s come back on resume', () => {
  const stateOf = async (world: ReturnType<typeof makeWorld>, key: string) =>
    (await world.service.status()).parts.find((part) => part.key === key);

  it('lets the part in its node finish and stay held; the parts not begun read waiting with the user’s cause and load once on resume', async () => {
    const world = makeWorld({});
    world.service.choose([
      chosenDiffusion(ALPHA, 6920),
      chosenDiffusion(BETA, 6920),
      chosenDiffusion(GAMMA, 6920),
    ]);
    const holdNow = world.engine.hold;
    let readEnds: () => void = () => undefined;
    world.engine.hold = (parts, place, signal, limitMs) =>
      parts[0]?.key === ALPHA
        ? new Promise<void>((resolve) => {
            readEnds = () => {
              void holdNow(parts, place, signal, limitMs).then(resolve);
            };
          })
        : holdNow(parts, place, signal, limitMs);
    await world.service.load({
      keys: [ALPHA, BETA, GAMMA],
      to: 'vram',
      cause: actCause('user', AT),
    });
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loading' });

    expect(world.service.takeLoadsOff()).toBe(true);
    await settle();
    for (const key of [BETA, GAMMA]) {
      expect(await stateOf(world, key)).toMatchObject({
        state: 'waiting',
        cause: { kind: 'user' },
      });
    }
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loading' });

    readEnds();
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loaded' });
    expect(world.engine.calls.holds).toEqual([ALPHA]);
    expect(world.engine.calls.releases).toEqual([]); // nothing held is freed

    world.service.giveLoadsBack();
    world.service.giveLoadsBack(); // the list is out after the first: a held load runs at most once
    await settle();
    expect(world.engine.calls.holds).toEqual([ALPHA, BETA, GAMMA]);
  });

  it('takes an act that waits behind a frame off: it reads waiting, nothing loads when the frame stops, and it runs on resume', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'waiting' });

    expect(world.service.takeLoadsOff()).toBe(true);
    expect(await stateOf(world, ALPHA)).toMatchObject({
      state: 'waiting',
      cause: { kind: 'user' },
    });
    world.turn.endHold();
    await settle();
    expect(world.engine.calls.holds).toEqual([]);

    world.service.giveLoadsBack();
    await settle();
    expect(world.engine.calls.holds).toEqual([ALPHA]);
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loaded' });
  });

  it('does not hold an automatic load: its part reads absent with the pause, and resume asks nothing for it', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    const holdNow = world.engine.hold;
    world.engine.hold = (parts, place, signal, limitMs) =>
      parts[0]?.key === ALPHA
        ? new Promise<void>(() => undefined)
        : holdNow(parts, place, signal, limitMs);
    await world.service.load({ keys: [ALPHA, BETA], to: 'vram', cause: actCause('auto', AT) });
    await settle();

    world.service.takeLoadsOff();
    expect(await stateOf(world, BETA)).toMatchObject({ state: 'absent', cause: { kind: 'pause' } });
    world.turn.hold();
    world.service.giveLoadsBack();
    expect(world.turn.waiting()).toBe(0); // no act was asked again
  });

  const chosenHelper = () =>
    ({
      spec: { key: 'llm', role: 'llm', class: 'llm' },
      name: 'Qwen 3.8 27B',
      models: [],
      device: 'gpu',
      auto: false,
      sizeMb: 15000,
      sizeFrom: 'estimate',
    }) as const;

  it('leaves the helper’s start the runtime has to the scheduler’s hold: its part keeps loading and ends loaded when the start does', async () => {
    const world = makeWorld({});
    world.service.choose([chosenHelper()]);
    let signal: AbortSignal | undefined;
    let landed: () => void = () => undefined;
    world.llm.load = (given) => (
      (signal = given),
      new Promise<void>((resolve) => {
        landed = () => {
          world.llm.state = 'ready'; // the server the start brought up
          resolve();
        };
      })
    );
    await world.service.load({ keys: ['llm'], to: 'auto', cause: actCause('user', AT) });
    await settle();
    expect(await stateOf(world, 'llm')).toMatchObject({ state: 'loading' });

    expect(world.service.takeLoadsOff()).toBe(false);
    await settle();
    expect(signal?.aborted).toBe(false);
    expect(await stateOf(world, 'llm')).toMatchObject({ state: 'loading' });

    landed();
    await settle();
    expect(await stateOf(world, 'llm')).toMatchObject({ state: 'loaded' });
  });

  it('holds the helper’s start while it has not reached the runtime: its part reads waiting, and the start waits for the resume', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenHelper()]);
    const holdNow = world.engine.hold;
    let readEnds: () => void = () => undefined;
    world.engine.hold = (parts, place, signal, limitMs) =>
      parts[0]?.key === ALPHA
        ? new Promise<void>((resolve) => {
            readEnds = () => {
              void holdNow(parts, place, signal, limitMs).then(resolve);
            };
          })
        : holdNow(parts, place, signal, limitMs);
    let started = false;
    world.llm.load = () => {
      started = true;
      world.llm.state = 'ready'; // the server the start brought up
      return Promise.resolve();
    };
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    await world.service.load({ keys: ['llm'], to: 'auto', cause: actCause('user', AT) });
    await settle();
    expect(await stateOf(world, 'llm')).toMatchObject({ state: 'waiting' });

    expect(world.service.takeLoadsOff()).toBe(true);
    await settle();
    expect(started).toBe(false);
    expect(await stateOf(world, 'llm')).toMatchObject({
      state: 'waiting',
      cause: { kind: 'user' },
    });

    readEnds();
    await settle();
    world.service.giveLoadsBack();
    await settle();
    expect(started).toBe(true);
    expect(await stateOf(world, 'llm')).toMatchObject({ state: 'loaded' });
  });

  /** A load whose GPU reading a pause overtakes: the pause's take-off lands while it reads. */
  const overtaken = async (world: ReturnType<typeof makeWorld>, request: LoadRequest) => {
    let letRead: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      letRead = resolve;
    });
    world.gpu.read = () => reading.then(() => EMPTY_GPU);
    const answer = world.service.load(request);
    world.service.takeLoadsOff();
    letRead();
    return answer;
  };

  it('holds a user’s load whose GPU reading a pause overtook (started, taken) and runs it on resume; one asked during the pause runs at once', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    const answer = await overtaken(world, {
      keys: [ALPHA],
      to: 'vram',
      cause: actCause('user', AT),
    });
    expect(answer).toEqual({ started: [ALPHA], refused: [] });
    await settle();
    expect(world.engine.calls.holds).toEqual([]);
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'waiting' });

    await world.service.load({ keys: [BETA], to: 'vram', cause: actCause('user', AT) });
    await settle();
    expect(world.engine.calls.holds).toEqual([BETA]);

    world.service.giveLoadsBack();
    await settle();
    expect(world.engine.calls.holds).toEqual([BETA, ALPHA]);
  });

  it('refuses an automatic load whose GPU reading a pause overtook, its job asks again', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    await expect(
      overtaken(world, { keys: [ALPHA], to: 'vram', cause: actCause('auto', AT) }),
    ).rejects.toMatchObject({ code: 'CANCELLED', details: { reason: 'paused' } });
    await settle();
    expect(world.engine.calls.holds).toEqual([]);
  });

  /** The GPU readings wait (`waiting` counts them; a load reads once, at its turn) until `end` lets them all through. */
  const gatedReads = (world: ReturnType<typeof makeWorld>) => {
    const gates: (() => void)[] = [];
    world.gpu.read = () =>
      new Promise((resolve) => {
        gates.push(() => {
          resolve(EMPTY_GPU);
        });
      });
    return {
      waiting: () => gates.length,
      end: async () => {
        world.gpu.read = () => Promise.resolve(EMPTY_GPU);
        for (const gate of gates.splice(0)) {
          gate();
        }
        await settle();
      },
    };
  };

  it('gives the held loads back in the order they were asked: a load the pause overtook in its reading before a helper start asked later', async () => {
    const world = makeWorld({});
    world.service.choose([
      chosenDiffusion(ALPHA, 6920),
      chosenDiffusion(BETA, 6920),
      chosenHelper(),
    ]);
    const order: string[] = [];
    const holdNow = world.engine.hold;
    let alphaEnds: () => void = () => undefined;
    world.engine.hold = (parts, place, signal, limitMs) => {
      order.push(parts[0]?.key ?? '');
      return parts[0]?.key === ALPHA
        ? new Promise<void>((resolve) => {
            alphaEnds = () => {
              void holdNow(parts, place, signal, limitMs).then(resolve);
            };
          })
        : holdNow(parts, place, signal, limitMs);
    };
    world.llm.load = () => {
      order.push('llm');
      world.llm.state = 'ready';
      return Promise.resolve();
    };
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    await settle(); // the engine reads `ALPHA`: the lane is busy
    world.turn.hold();
    const asked = new Date(Date.parse(AT) + 1000).toISOString();
    await world.service.loadAtTurn({ keys: [BETA], to: 'ram', cause: actCause('user', asked) });
    const later = new Date(Date.parse(AT) + 2000).toISOString();
    await world.service.load({ keys: ['llm'], to: 'ram', cause: actCause('user', later) });
    await settle(); // the helper's start is queued behind `ALPHA`
    const reads = gatedReads(world);
    world.turn.endHold(); // the load of `BETA` takes its turn and reads the GPU
    await settle();

    world.service.takeLoadsOff();
    await reads.end();
    alphaEnds();
    await settle();
    order.length = 0;

    world.service.giveLoadsBack();
    await settle();
    expect(order).toEqual([BETA, 'llm']);
  });

  it('asks a load once when a pause and a resume both land while its turn reads the GPU', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    const reads = gatedReads(world);
    world.turn.endHold();
    await settle();
    expect(reads.waiting()).toBe(1); // the load's turn reads the GPU

    world.service.takeLoadsOff();
    world.service.giveLoadsBack();
    await settle();
    expect(reads.waiting()).toBe(1); // the resume asked no second run of it
    await reads.end();
    expect(world.engine.calls.holds).toEqual([ALPHA]);
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loaded' });
  });
});
