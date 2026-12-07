import { describe, expect, it } from 'vitest';

import { EMPTY_GPU } from '../../memory/testing/index.ts';
import { makeTurnWorld } from '../../testing/memory-turn-world.ts';
import { flush, id, partOf } from '../../testing/scheduler-fixture.ts';

// The pause interrupts, the resume continues: a load the user asked for that the pause took off comes back by itself, in
// its turn before the frames. The real scheduler over the real memory service; `log` is the engine's calls and the jobs' starts.

const A = partOf('a').key;
const B = partOf('b').key;
type World = ReturnType<typeof makeTurnWorld>;
type Act = (w: World) => Promise<unknown>;

/** A world whose job 1 (model `a`) holds the lane, with the user's load of `b` waiting behind it for its turn. */
const loadWaitsBehindJob = async (): Promise<World> => {
  const w = makeTurnWorld({ act: () => 'hold' });
  w.choose('a', 'b');
  await w.service.loadAtTurn({ keys: [A], to: 'vram', cause: w.cause });
  await flush();
  w.add(1, 'a');
  await flush();
  await w.service.loadAtTurn({ keys: [B], to: 'vram', cause: w.cause });
  w.add(2, 'a');
  await flush();
  w.log.length = 0;
  return w;
};

describe('a pause and the loads the user asked for', () => {
  it('reads a load that waits behind a job as waiting through the pause, and runs it after the resume before the next job', async () => {
    const w = await loadWaitsBehindJob();

    w.scheduler.pause();
    await flush();
    expect(await w.partOfModel('b')).toMatchObject({ state: 'waiting', cause: { kind: 'user' } });
    expect(w.log).toEqual([]);

    w.scheduler.resume();
    await flush();
    expect(w.log).toEqual([`hold ${B}`, `job ${id(1)} starts`]);
    expect(await w.partOfModel('b')).toMatchObject({ state: 'loaded' });
    expect(w.violations).toEqual([]);
  });

  it('runs only the later-asked of two held loads of one part, as it would with no pause', async () => {
    const w = await loadWaitsBehindJob(); // the earlier: `b` to VRAM
    const later = { ...w.cause, at: new Date(Date.parse(w.cause.at) + 1000).toISOString() };
    await w.service.loadAtTurn({ keys: [B], to: 'ram', cause: later });
    await flush();

    w.scheduler.pause();
    await flush();
    w.scheduler.resume();
    await flush();
    expect(w.log.filter((call) => call === `hold ${B}`)).toHaveLength(1);
    expect(await w.partOfModel('b')).toMatchObject({ state: 'loaded', placement: 'ram' });
  });

  it('holds the items of a load that were queued and not begun, lets the part the engine reads finish, and runs the rest after the resume', async () => {
    const w = makeTurnWorld();
    w.choose('a', 'b');
    const holdNow = w.engine.hold;
    let readEnds: () => void = () => undefined;
    w.engine.hold = (parts, place, signal, limitMs) =>
      parts[0]?.key === A
        ? new Promise<void>((resolve) => {
            readEnds = () => {
              void holdNow(parts, place, signal, limitMs).then(resolve);
            };
          })
        : holdNow(parts, place, signal, limitMs);
    await w.service.loadAtTurn({ keys: [A, B], to: 'vram', cause: w.cause });
    await flush();

    w.scheduler.pause();
    readEnds();
    await flush();
    expect(await w.partOfModel('a')).toMatchObject({ state: 'loaded' });
    expect(await w.partOfModel('b')).toMatchObject({ state: 'waiting', cause: { kind: 'user' } });
    w.add(1, 'a');
    await flush();
    w.log.length = 0;

    w.scheduler.resume();
    await flush();
    expect(w.log).toEqual([`hold ${B}`, `job ${id(1)} starts`]);
  });

  it('holds a load whose GPU reading the pause overtook, answers started, and runs it after the resume', async () => {
    const w = makeTurnWorld();
    w.choose('a');
    let letRead: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      letRead = resolve;
    });
    w.gpu.read = () => reading.then(() => EMPTY_GPU);
    const answer = w.service.loadAtTurn({ keys: [A], to: 'vram', cause: w.cause });
    await flush();

    w.scheduler.pause();
    letRead();
    await expect(answer).resolves.toEqual({ started: [A], refused: [] });
    await flush();
    expect(w.log).toEqual([]);
    expect(await w.partOfModel('a')).toMatchObject({ state: 'waiting' });

    w.scheduler.resume();
    await flush();
    expect(w.log).toEqual([`hold ${A}`]);
  });

  it.each<[string, Act, number]>([
    ['a cancel', (w: World) => Promise.resolve(w.service.cancel(B)), 0],
    [
      'an unload',
      (w: World) => w.service.unloadAtTurn({ keys: [B], to: 'none', cause: w.cause }),
      0,
    ],
    [
      'a newer load, which runs at once',
      (w: World) => w.service.loadAtTurn({ keys: [B], to: 'ram', cause: w.cause }),
      1,
    ],
    [
      'the engine crashing',
      (w: World) => {
        w.service.engineStopped('crash');
        return Promise.resolve();
      },
      0,
    ],
    [
      'the studio stopping',
      async (w: World) => {
        await w.scheduler.stop();
        w.service.stop();
      },
      0,
    ],
  ])('never runs the held load after %s during the pause', async (_word, act, loads) => {
    const w = await loadWaitsBehindJob();
    w.scheduler.pause();
    await flush();

    await act(w);
    await flush();
    w.scheduler.resume();
    await flush();
    expect(w.log.filter((call) => call === `hold ${B}`)).toHaveLength(loads);
    expect(w.violations).toEqual([]);
  });
});
