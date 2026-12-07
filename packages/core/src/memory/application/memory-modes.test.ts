import { describe, expect, it } from 'vitest';

import { actCause } from '../domain/causes.ts';
import { chosenDiffusion, settle } from '../testing/index.ts';
import { makeServiceWorld } from '../testing/service-world.ts';

import type { ChosenPart, MemoryService } from './memory-service.ts';

const LEAD = actCause('user', '2026-10-24T10:00:00.000Z');
const ALPHA = 'diffusion:aaaaaaaaaaaaaaaa';
const BETA = 'diffusion:bbbbbbbbbbbbbbbb';
const MODEL_MB = 6920;

/** The helper as a chosen part. */
const helper = (): ChosenPart => ({
  spec: { key: 'llm', role: 'llm', class: 'llm' },
  name: 'Qwen 3.8 27B',
  models: [],
  device: 'gpu',
  auto: true,
  sizeMb: 15000,
  sizeFrom: 'estimate',
});

/** One part of a status by key. */
const partOf = async (service: MemoryService, key: string) =>
  (await service.status({ fresh: true })).parts.find((part) => part.key === key);

describe('where a part loads: its own place, its group’s, or «Авто»', () => {
  it('a load without a placement takes the place chosen for each part, «Авто» by default; an explicit one stays a one-off', async () => {
    const world = makeServiceWorld({});
    world.config.setPlace(ALPHA, 'ram');
    world.service.choose([chosenDiffusion(ALPHA, MODEL_MB), chosenDiffusion(BETA, MODEL_MB)]);
    await world.service.load({ keys: [ALPHA, BETA], cause: LEAD });
    await settle();
    expect(await partOf(world.service, ALPHA)).toMatchObject({
      place: 'ram',
      placement: 'ram',
      where: 'ram',
    });
    expect(await partOf(world.service, BETA)).toMatchObject({
      place: 'vram',
      placement: 'auto',
      where: 'auto',
    });

    // an explicit placement is honoured and stores nothing
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: LEAD });
    await settle();
    expect(await partOf(world.service, ALPHA)).toMatchObject({
      placement: 'vram',
      where: 'ram',
    });
  });

  it('a stored place is honoured whatever the switch says: it is a job’s load too', async () => {
    const world = makeServiceWorld({});
    world.config.setAutoLoad({ diffusion: true });
    world.config.setPlace(ALPHA, 'ram'); // the place and the switch are two settings
    world.service.choose([chosenDiffusion(ALPHA, MODEL_MB)]);
    await world.service.load({ keys: [ALPHA], cause: actCause('auto', LEAD.at) });
    await settle();
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'ram' });
  });

  it('a part that computes on the CPU has RAM as its one place', async () => {
    const world = makeServiceWorld({});
    world.service.choose([{ ...chosenDiffusion(ALPHA, MODEL_MB), device: 'cpu' }]);
    await world.service.load({ keys: [ALPHA], cause: LEAD });
    await settle();
    expect(await partOf(world.service, ALPHA)).toMatchObject({
      place: 'ram',
      placement: 'ram',
      where: 'ram',
    });

    // a flip of the switch and back leaves it there
    world.config.setAutoLoad({ diffusion: true });
    expect(await partOf(world.service, ALPHA)).toMatchObject({ placement: 'ram' });
    world.config.setAutoLoad({ diffusion: false });
    expect(await partOf(world.service, ALPHA)).toMatchObject({ placement: 'ram' });
  });

  it('a load by hand moves a part at once to the place a setting has just given it', async () => {
    const world = makeServiceWorld({});
    world.service.choose([chosenDiffusion(ALPHA, MODEL_MB)]);
    await world.service.load({ keys: [ALPHA], cause: LEAD });
    await settle();

    // the window's pick: the stored place first (the placement follows, nothing moves), then the load to it
    world.config.setPlace(ALPHA, 'ram');
    await world.service.load({ keys: [ALPHA], to: 'ram', cause: LEAD });
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'ram' });

    // placed `ram` and there already: nothing more to do
    await world.service.load({ keys: [ALPHA], to: 'ram', cause: LEAD });
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
  });

  it('a switch’s flip moves and re-places nothing; a place’s change sets a held part’s placement with no move, and a job’s end settles it', async () => {
    const world = makeServiceWorld({});
    world.service.choose([chosenDiffusion(ALPHA, MODEL_MB), chosenDiffusion(BETA, MODEL_MB)]);
    await world.service.load({ keys: [ALPHA, BETA], cause: LEAD });
    await settle();

    world.config.setAutoLoad({ diffusion: true });
    expect(await partOf(world.service, ALPHA)).toMatchObject({ placement: 'auto', place: 'vram' });
    world.config.setAutoLoad({ diffusion: false });
    expect(await partOf(world.service, ALPHA)).toMatchObject({ placement: 'auto', place: 'vram' });

    world.config.setPlace(ALPHA, 'ram');
    expect(await partOf(world.service, ALPHA)).toMatchObject({ placement: 'ram', place: 'vram' });
    expect(await partOf(world.service, BETA)).toMatchObject({ placement: 'auto' }); // another part's own choice stays
    // nothing loaded, unloaded or moved by the settings
    expect(world.engine.calls.holds).toEqual([ALPHA, BETA]);
    expect(world.engine.calls.offloads).toEqual([]);
    expect(world.engine.calls.releases).toEqual([]);

    // a job uses the part; when the last one ends the part settles on its new placement
    world.demand.setNeeded([ALPHA]);
    await world.service.status({ fresh: true });
    world.demand.setNeeded([]);
    await settle();
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'ram' });
  });

  it('a placement chosen by hand is not touched by a setting that does not change its group’s mode', async () => {
    const world = makeServiceWorld({});
    world.service.choose([chosenDiffusion(ALPHA, MODEL_MB)]);
    await world.service.load({ keys: [ALPHA], to: 'ram', cause: LEAD });
    await settle();
    world.config.setAutoLoad({ llm: true }); // another group
    expect(await partOf(world.service, ALPHA)).toMatchObject({ placement: 'ram' });
  });

  it('a switch turned off ends the helper’s park: it is plainly absent and a call no longer brings it back', async () => {
    const world = makeServiceWorld({});
    world.config.setAutoLoad({ llm: true });
    world.service.choose([helper()]);
    await world.service.load({ keys: ['llm'], cause: LEAD });
    await settle();
    expect(await world.service.parkLlm(actCause('room', LEAD.at, 'a model'))).toBe(true);
    expect(await partOf(world.service, 'llm')).toMatchObject({ parked: true, state: 'absent' });

    world.config.setAutoLoad({ llm: false });
    await settle();
    expect(await partOf(world.service, 'llm')).toMatchObject({ parked: false, state: 'absent' });
    expect(world.llm.unloads).toBe(1);
    expect(world.llm.loads).toBe(1); // nothing came back
  });

  it('a held helper whose chosen place differs from where it runs reads as stale, whatever the switch says, and its restart takes the place', async () => {
    const world = makeServiceWorld({});
    world.service.choose([helper()]);
    await world.service.load({ keys: ['llm'], cause: LEAD });
    await settle();
    expect(await partOf(world.service, 'llm')).toMatchObject({ place: 'vram', stale: false });

    world.config.setPlace('llm', 'ram');
    expect(await partOf(world.service, 'llm')).toMatchObject({ place: 'vram', stale: true });
    expect(world.llm.loads).toBe(1); // nothing restarts by itself
    world.config.setAutoLoad({ llm: true }); // the switch is another setting
    expect(await partOf(world.service, 'llm')).toMatchObject({ stale: true });
    world.config.setPlace('llm', 'auto'); // «Авто» is satisfied where it runs
    expect(await partOf(world.service, 'llm')).toMatchObject({ stale: false });
    world.config.setPlace('llm', 'ram');
    expect(await partOf(world.service, 'llm')).toMatchObject({ stale: true });

    // the row's restart: an unload, then a load as the group says
    await world.service.unload({ keys: ['llm'], to: 'none', cause: LEAD });
    await settle();
    await world.service.load({ keys: ['llm'], cause: LEAD });
    await settle();
    expect(world.llm.lastCpu).toBe(true);
    expect(await partOf(world.service, 'llm')).toMatchObject({ place: 'ram', stale: false });
  });
});
