import { describe, expect, it } from 'vitest';

import { EMPTY_GPU } from '../../memory/testing/index.ts';
import { flush, gpu, id, partOf, setup } from '../../testing/scheduler-fixture.ts';
import { makeTurnWorld } from '../../testing/memory-turn-world.ts';
import { makeStartEngines } from './start-engines.ts';

const MINUTE = 60_000;
const A = partOf('a').key;
const B = partOf('b').key;

describe('stopEnginesIf (a stop a setting asks for)', () => {
  it('asks in its turn, after the act before it, and an answer of no stops nothing', async () => {
    const t = setup();
    await t.gpuEngine.ensureRunning();
    let endAct = (): void => undefined;
    const settled = new Promise<void>((done) => {
      endAct = done;
    });
    void t.scheduler.act(() => Promise.resolve({ answer: undefined, settled }));
    await flush();
    const asked: string[] = [];

    const stop = t.scheduler.stopEnginesIf(() => {
      asked.push('asked');
      return Promise.resolve(false);
    });
    await flush();
    expect(asked).toEqual([]); // the act holds the lane: what it loads must be in the reading

    endAct();
    expect(await stop).toEqual([]);
    expect(asked).toEqual(['asked']);
    expect(t.gpuEngine.calls.stopped).toBe(0);
    expect(await t.scheduler.stopEnginesIf(() => Promise.resolve(true))).toEqual(['gpu']);
  });
});

describe('a memory act asked for while the lane looks free', () => {
  it('goes before the job whose gate is being read, so its caller does not wait for the job', async () => {
    const t = setup({ act: () => 'hold' });
    let letRead: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      letRead = resolve;
    });
    t.probe.read = () => reading.then(() => gpu(8000));
    t.add(1);
    await flush();
    expect(t.scheduler.held()).toBe(false);

    const asked = t.scheduler.act(() =>
      Promise.resolve({ answer: [...t.started], settled: Promise.resolve() }),
    );
    letRead();
    expect(await asked).toEqual([]);
    await flush();
    expect(t.started).toEqual([id(1)]);
  });

  it('reads the lane held while an engine stops', async () => {
    const t = setup();
    t.add(1);
    await flush();
    await t.gpuEngine.ensureRunning();
    let letStop: () => void = () => undefined;
    t.gpuEngine.stop = () =>
      new Promise<void>((resolve) => {
        letStop = resolve;
      });
    const stopping = t.scheduler.stopEngines();
    await flush();
    expect(t.scheduler.held()).toBe(true);
    letStop();
    await stopping;
    expect(t.scheduler.held()).toBe(false);
  });
});

describe('system.startEngine', () => {
  it('refuses an engine taken out of use with nothing started', async () => {
    const t = setup();
    const entry = { engine: t.gpuEngine, version: 'v', lock: 'l', usesGpu: true };
    const start = makeStartEngines({
      registry: { all: () => [entry, { ...entry, suspended: 'it is being installed' }] },
      scheduler: t.scheduler,
    });
    await expect(start()).rejects.toMatchObject({ code: 'ENGINE_UNAVAILABLE' });
    expect(t.gpuEngine.calls.ensureRunning).toBe(0);
  });
});

describe('every act that reaches the engine takes a turn on the GPU lane', () => {
  it('an idle step that falls due beside a long job waits for it: the engine is never called beside the job and the part never fails', async () => {
    const w = makeTurnWorld({ act: (job) => (job === id(1) ? 'hold' : 'done') });
    w.choose('a', 'b');
    await w.service.loadAtTurn({ keys: [A, B], to: 'auto', cause: w.cause });
    await flush();
    w.log.length = 0;

    w.add(1, 'a');
    await flush();
    expect(w.state(1)).toBe('running');

    w.advance(10 * MINUTE); // model B's part reaches its idle deadline while model A's job runs
    await flush();
    expect(w.log).toEqual([`job ${id(1)} starts`]);
    expect(await w.partOfModel('b')).toMatchObject({ state: 'loaded', place: 'vram' });

    w.release(id(1));
    await flush();
    expect(w.state(1)).toBe('done');
    expect(w.violations).toEqual([]);
    expect(w.log).toEqual([`job ${id(1)} starts`, `offload ${B}`]);
    expect(await w.partOfModel('b')).toMatchObject({
      state: 'loaded',
      place: 'ram',
      cause: { kind: 'idle' },
    });
  });

  it('the restore after a job goes before the next job starts, never beside it', async () => {
    const w = makeTurnWorld({ act: () => 'hold' });
    w.choose('a', 'b');
    await w.service.loadAtTurn({ keys: [A], to: 'ram', cause: w.cause });
    await w.service.loadAtTurn({ keys: [B], to: 'vram', cause: w.cause });
    await flush();
    w.log.length = 0;

    w.add(1, 'a');
    w.add(2, 'b');
    await flush();
    expect(w.state(1)).toBe('running');
    // the engine brings model A's part up to the GPU for its stage, and leaves it there
    await w.engine.hold([partOf('a')], 'vram', new AbortController().signal);

    w.release(id(1));
    await flush();
    expect(w.state(2)).toBe('running');
    expect(w.violations).toEqual([]);
    expect(w.log).toEqual([`job ${id(1)} starts`, `offload ${A}`, `job ${id(2)} starts`]);
    expect(await w.partOfModel('a')).toMatchObject({ place: 'ram', cause: { kind: 'restore' } });
  });

  it('a helper lease that makes its room and an idle step that falls due behind it do not deadlock', async () => {
    const w = makeTurnWorld();
    w.choose('a', 'b');
    await w.service.loadAtTurn({ keys: [A], to: 'auto', cause: w.cause });
    await w.service.loadAtTurn({ keys: [B], to: 'auto', cause: w.cause });
    await flush();
    w.log.length = 0;
    w.gpu.reading = { ...EMPTY_GPU, freeMb: 1000 };

    let letGo: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    const lease = w.scheduler.withGpu(
      async () => {
        await w.service.makeRoomForLlm(2500); // what the runtime's room check asks at the lease's turn
        await gate;
        return 'called';
      },
      { lease: { id: 'llm_0000000001', kind: 'prompt', label: 'a call', author: 'user' } },
    );
    await flush();
    expect(w.log).toEqual([`offload ${A}`]); // the lease stepped the auto part to RAM inside its own turn

    w.advance(10 * MINUTE); // model B's idle step falls due behind the lease
    await flush();
    expect(w.log).toEqual([`offload ${A}`]);

    letGo();
    await expect(lease).resolves.toBe('called');
    await flush();
    expect(w.log).toEqual([`offload ${A}`, `offload ${B}`]);
    expect(w.violations).toEqual([]);
  });

  it('the idle step that takes the last part out of memory stops the engine after its turn, and does not wait for itself', async () => {
    const w = makeTurnWorld({ idle: { toRam: null, out: 30 } });
    w.choose('a');
    await w.service.loadAtTurn({ keys: [A], to: 'vram', cause: w.cause });
    await flush();
    w.log.length = 0;
    w.add(1, 'a');
    await flush();
    expect(w.state(1)).toBe('done');

    w.advance(30 * MINUTE);
    await flush();
    expect(w.log).toEqual([`job ${id(1)} starts`, `release ${A}`]);
    expect(await w.partOfModel('a')).toMatchObject({ state: 'absent' });
    expect(w.gpuEngine.calls.stopped).toBe(1);
    expect(w.violations).toEqual([]);
  });
});
