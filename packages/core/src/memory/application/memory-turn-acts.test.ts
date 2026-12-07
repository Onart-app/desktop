import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { actCause } from '../domain/causes.ts';
import { chosenDiffusion, EMPTY_GPU, settle } from '../testing/index.ts';
import { makeServiceWorld as makeWorld, SERVICE_WORLD_START } from '../testing/service-world.ts';

import type { GpuTurn } from './ports.ts';

const AT = SERVICE_WORLD_START;
const ALPHA = 'diffusion:aaaaaaaaaaaaaaaa';
const BETA = 'diffusion:bbbbbbbbbbbbbbbb';

describe('the user’s acts wait for the GPU lane’s turn', () => {
  const stateOf = async (world: ReturnType<typeof makeWorld>, key: string) =>
    (await world.service.status()).parts.find((part) => part.key === key);

  it('while a job holds the lane a load answers started at once, reads waiting, and lands at its turn', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();

    const answer = await world.service.loadAtTurn({
      keys: [ALPHA],
      to: 'vram',
      cause: actCause('user', AT),
    });
    expect(answer).toEqual({ started: [ALPHA], refused: [] });
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'waiting' });
    expect(world.engine.calls.holds).toEqual([]); // the engine never met it beside the job

    world.turn.endHold();
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loaded' });
    expect(world.engine.calls.holds).toEqual([ALPHA]);
  });

  it('answers as `load` does while the lane is free, a refusal included', async () => {
    const world = makeWorld({ ram: { totalMb: 65536, freeMb: 1000 } });
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    const answer = await world.service.loadAtTurn({
      keys: [ALPHA],
      to: 'ram',
      cause: actCause('user', AT),
    });
    expect(answer.started).toEqual([]);
    expect(answer.refused).toMatchObject([{ key: ALPHA, code: 'NO_ROOM' }]);
  });

  it('a refusal at the turn goes to the part’s row, and the part never reads failed', async () => {
    const world = makeWorld({ ram: { totalMb: 65536, freeMb: 1000 } });
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'ram', cause: actCause('user', AT) });
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'waiting' });

    world.turn.endHold();
    await settle();
    const row = await stateOf(world, ALPHA);
    expect(row).toMatchObject({ state: 'absent', room: { note: 'no-ram' } });
    expect(world.engine.calls.holds).toEqual([]);
  });

  it('a cancel takes the act off with no failure; an act not cancelled still loads', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    await world.service.loadAtTurn({ keys: [BETA], to: 'vram', cause: actCause('user', AT) });

    expect(world.service.cancel(ALPHA)).toBe(true);
    expect(world.turn.waiting()).toBe(1);
    world.turn.endHold();
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'absent' });
    expect(await stateOf(world, BETA)).toMatchObject({ state: 'loaded' });
    expect((await world.service.status()).parts.filter((part) => part.state === 'failed')).toEqual(
      [],
    );
  });

  it('a part reads waiting until its own load queued it: a wait that follows it never reads absent on the way', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    world.turn.endHold();
    await settle();
    expect(world.service.recent(ALPHA).map(({ from, to }) => [from, to])).toEqual([
      ['absent', 'waiting'],
      ['waiting', 'loading'],
      ['loading', 'loaded'],
    ]);
  });

  it('a refusal at the turn is on the row before the part reads absent, so a wait hears a refusal and not a cancel', async () => {
    const world = makeWorld({ ram: { totalMb: 65536, freeMb: 1000 } });
    const absentRooms: unknown[] = [];
    world.events.subscribe((event) => {
      if (event.type === 'memory.changed' && event.data.change?.to === 'absent') {
        absentRooms.push(event.data.status.parts.find((part) => part.key === ALPHA)?.room);
      }
    });
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'ram', cause: actCause('user', AT) });
    world.turn.endHold();
    await settle();
    expect(absentRooms).toMatchObject([{ note: 'no-ram' }]);
  });

  it('an engine crash takes a waiting act off: the part stays absent and nothing loads at the turn', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });

    world.service.engineStopped('crash');
    expect(await stateOf(world, ALPHA)).toMatchObject({
      state: 'absent',
      cause: { kind: 'engine-exit' },
    });
    expect(world.turn.waiting()).toBe(0);

    world.turn.endHold();
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'absent' });
    expect(world.engine.calls.holds).toEqual([]);
  });

  it('a stop of the engine is no loss: a load asked during it still reads waiting and lands at its turn', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });

    world.service.engineStopped('stop');
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'waiting' });

    world.turn.endHold();
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loaded' });
    expect(world.engine.calls.holds).toEqual([ALPHA]);
  });

  it('a job’s end moves an «Авто» part nowhere, the one the idle step put in RAM included; idle leaves a fixed `vram` part', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    await world.service.load({ keys: [ALPHA], to: 'auto', cause: actCause('user', AT) });
    await world.service.load({ keys: [BETA], to: 'vram', cause: actCause('user', AT) });
    await settle();
    world.advance(10 * 60_000);
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({
      place: 'ram',
      placement: 'auto',
      cause: { kind: 'idle' },
    });
    expect(await stateOf(world, BETA)).toMatchObject({ place: 'vram', placement: 'vram' }); // fixed: idle leaves it

    world.engine.calls.holds.length = 0;
    world.demand.setNeeded([ALPHA]); // a job that used the part runs and ends
    world.demand.setNeeded([]);
    await settle();
    await settle();
    expect(world.engine.calls.holds).toEqual([]);
    expect(await stateOf(world, ALPHA)).toMatchObject({ place: 'ram', placement: 'auto' });
  });

  it('a load of the helper during a job waits for its lease: the room is judged as it will be after the job', async () => {
    const world = makeWorld({ gpu: { ...EMPTY_GPU, freeMb: 3000 }, sizesMb: { [ALPHA]: 13571 } });
    world.service.choose([
      chosenDiffusion(ALPHA, 13571),
      {
        spec: { key: 'llm', role: 'llm', class: 'llm' },
        name: 'gemma',
        models: [],
        device: 'gpu',
        auto: true,
        sizeMb: 10000,
        sizeFrom: 'estimate',
      },
    ]);
    await world.service.load({ keys: [ALPHA], to: 'auto', cause: actCause('user', AT) });
    await settle();
    const held = world.engine.held.get(ALPHA);
    if (held !== undefined) {
      world.engine.held.set(ALPHA, { ...held, vramBytes: held.sizeBytes }); // the job brought it up
    }
    await world.service.status({ fresh: true });
    world.service.setUse(ALPHA, { kind: 'job', jobId: 'job_0000000001', loras: 0 });

    const answer = await world.service.load({
      keys: ['llm'],
      to: 'auto',
      cause: actCause('user', AT),
    });
    expect(answer).toEqual({ started: ['llm'], refused: [] });
  });

  it('a load given up ends before the next part starts: the engine, one prompt at a time, never refuses the next', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    const holdNow = world.engine.hold;
    let ended: () => void = () => undefined;
    world.engine.hold = (parts, place, signal) =>
      parts[0]?.key === ALPHA
        ? new Promise<void>((resolve) => {
            ended = resolve;
          })
        : holdNow(parts, place, signal);
    await world.service.load({ keys: [ALPHA, BETA], to: 'vram', cause: actCause('user', AT) });
    await settle();

    expect(world.service.cancel(ALPHA)).toBe(true);
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'unloading' });
    expect(world.engine.calls.holds).toEqual([]);

    ended();
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'absent' });
    expect(world.engine.calls.releases).toEqual([ALPHA]);
    expect(await stateOf(world, BETA)).toMatchObject({ state: 'loaded' });
  });

  it('a slow load is not given up at the 120 s of other acts: its limit covers the engine’s start', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 1000)]);
    world.engine.hold = () => new Promise<void>(() => undefined);
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    await settle();

    world.advance(130_000);
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loading' });

    world.advance(170_000);
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'unloading' });
    world.advance(120_000); // a call that never ends cannot hold the lane
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({
      state: 'failed',
      error: { code: 'UNCONFIRMED' },
    });
  });

  it('gives a big part more time to read than the floor, and tells the engine the same limit', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 12_000)]); // 300 s at a slow disk, plus the engine's 180 s start
    const limits: (number | undefined)[] = [];
    world.engine.hold = (_parts, _place, _signal, limitMs) => {
      limits.push(limitMs);
      return new Promise<void>(() => undefined);
    };
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    await settle();

    world.advance(400_000); // past the floor of 300 s
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loading' });
    world.advance(100_000);
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'unloading' });
    expect(limits).toEqual([480_000]);
  });

  it('a cancel of one part leaves the other parts of its act to load', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({
      keys: [ALPHA, BETA],
      to: 'vram',
      cause: actCause('user', AT),
    });
    expect(world.service.cancel(ALPHA)).toBe(true);
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'absent' });
    expect(await stateOf(world, BETA)).toMatchObject({ state: 'waiting' });
    world.turn.endHold();
    await settle();
    expect(world.engine.calls.holds).toEqual([BETA]);
    expect(await stateOf(world, BETA)).toMatchObject({ state: 'loaded' });
  });

  it('a cancel while the act is judged at its turn leaves nothing in memory', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    let letRead: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      letRead = resolve;
    });
    world.gpu.read = () => reading.then(() => EMPTY_GPU);
    world.turn.endHold();
    await settle();
    expect(world.service.cancel(ALPHA)).toBe(true);
    letRead();
    await settle();
    expect(world.engine.held.has(ALPHA)).toBe(false);
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'absent' });
  });

  it('a part that failed reads waiting when it is asked for again behind a job', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    const hold = world.engine.hold;
    world.engine.hold = () => Promise.reject(new AppError('ENGINE_FAILED', 'it broke'));
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'failed' });

    world.engine.hold = hold;
    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'waiting' });
    world.turn.endHold();
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loaded' });
  });

  it('a waiting act takes no room: the place left from the part’s old load is no rival at its turn', async () => {
    const world = makeWorld({ ram: { totalMb: 65536, freeMb: 9000 } });
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    await world.service.load({ keys: [ALPHA], to: 'ram', cause: actCause('user', AT) });
    await settle();
    await world.service.unload({ keys: [ALPHA], to: 'none', cause: actCause('user', AT) });
    await settle();

    world.turn.hold();
    await world.service.loadAtTurn({ keys: [ALPHA], to: 'ram', cause: actCause('user', AT) });
    world.turn.endHold();
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loaded', place: 'ram' });
  });

  it('a held part a job uses takes the new placement at once and goes there after the job', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: actCause('user', AT) });
    await settle();
    world.demand.setNeeded([ALPHA]);
    world.service.setUse(ALPHA, { kind: 'job', jobId: 'job_0000000001', loras: 0 });
    world.turn.hold();

    await world.service.loadAtTurn({ keys: [ALPHA], to: 'ram', cause: actCause('user', AT) });
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loaded', placement: 'ram' });
    expect(world.engine.calls.offloads).toEqual([]);

    world.service.setUse(ALPHA, null);
    world.demand.setNeeded([]); // the job ended
    world.turn.endHold();
    await settle();
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
    expect(world.service.recent(ALPHA).at(-1)).toMatchObject({ cause: { kind: 'restore' } });
  });

  it('an unload refuses a part the job uses now, and unloads the others after the job', async () => {
    const world = makeWorld({});
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 6920)]);
    await world.service.load({ keys: [ALPHA, BETA], to: 'vram', cause: actCause('user', AT) });
    await settle();
    world.service.setUse(ALPHA, { kind: 'job', jobId: 'job_0000000001', loras: 0 });
    world.turn.hold();

    const answer = await world.service.unloadAtTurn({
      keys: [ALPHA, BETA],
      to: 'none',
      cause: actCause('user', AT),
    });
    expect(answer.started).toEqual([BETA]);
    expect(answer.refused).toMatchObject([{ key: ALPHA, code: 'IN_USE' }]);
    expect(world.engine.calls.releases).toEqual([]);

    world.turn.endHold();
    await settle();
    expect(world.engine.calls.releases).toEqual([BETA]);
    expect(await stateOf(world, ALPHA)).toMatchObject({ state: 'loaded' });
  });

  it('refuses a part the table does not know now, with nothing waiting', async () => {
    const world = makeWorld({});
    world.turn.hold();
    await expect(
      world.service.loadAtTurn({
        keys: ['diffusion:cccccccccccccccc'],
        to: 'vram',
        cause: actCause('user', AT),
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', details: { reason: 'unknown-part' } });
    expect(world.turn.waiting()).toBe(0);
    expect(world.service.knows(ALPHA)).toBe(false);
  });

  it('an act that fails at its turn shows on the part’s row; a cancel of it is no failure', async () => {
    const failing: GpuTurn = {
      held: () => true,
      run: () => Promise.reject(new AppError('INTERNAL', 'the turn broke')),
    };
    const world = makeWorld({ turn: failing });
    world.service.choose([chosenDiffusion(ALPHA, 6920)]);
    const answer = await world.service.loadAtTurn({
      keys: [ALPHA],
      to: 'vram',
      cause: actCause('user', AT),
    });
    expect(answer.started).toEqual([ALPHA]);
    await settle();
    expect(await stateOf(world, ALPHA)).toMatchObject({
      state: 'failed',
      error: { code: 'INTERNAL', message: 'the turn broke' },
    });
  });
});
