import { cardIdOf, isMainFrame } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { REQUEST, setupGeneration } from '../../testing/generation-world.ts';

import type { Frame } from '@onart/contracts';

// A request of several seeds with no base fills one card: the first frame to finish is its main, every later one a version.

const THREE = { ...REQUEST, seeds: [5, 6, 7] };

/** A world whose engine holds its first run until `release`, so the rest of a request waits queued. */
const heldWorld = () => {
  const gate = Promise.withResolvers<undefined>();
  const arrived = Promise.withResolvers<undefined>();
  const world = setupGeneration({
    seeds: [5, 6, 7, 8, 9],
    hold: () => {
      arrived.resolve(undefined);
      return gate.promise;
    },
  });
  return {
    ...world,
    arrived: arrived.promise,
    release: () => {
      gate.resolve(undefined);
    },
  };
};

const cardsOf = (frames: readonly Frame[]): Set<string> => new Set(frames.map(cardIdOf));

/** Every row of a frame store as a read gives it (with its card's `main` and `versionCount`), oldest first. */
const readAll = (store: {
  rows: readonly Frame[];
  findById(id: Frame['id']): Frame | undefined;
}): Frame[] =>
  store.rows.flatMap((row) => {
    const read = store.findById(row.id);
    return read === undefined ? [] : [read];
  });

describe('a request of several seeds', () => {
  it('files its frames in one card, the first to finish its main, and a request of one seed in a card of its own', async () => {
    const { submit, settle, frames, jobs } = setupGeneration();

    await submit(THREE);
    await settle();

    const rows = readAll(frames);
    expect(rows).toHaveLength(3);
    expect(cardsOf(rows).size).toBe(1);
    expect(rows[0]?.cardId).toMatch(/^crd_/);
    expect(rows.map(isMainFrame)).toEqual([true, false, false]);
    expect(rows[0]?.versionCount).toBe(3);
    expect(jobs.records.every((record) => record.job.batch === true)).toBe(true);
    expect(jobs.records.every((record) => record.resolved.cardId === rows[0]?.cardId)).toBe(true);

    await submit({ ...REQUEST, seeds: [9] });
    await settle();
    const alone = frames.rows.at(-1);
    expect(alone).not.toHaveProperty('cardId');
    expect(jobs.records.at(-1)?.job).not.toHaveProperty('batch');
  });

  it('leaves the main to the next to finish when the first seed is cancelled', async () => {
    const world = heldWorld();
    const { jobIds } = await world.submit(THREE);
    await world.arrived;
    world.executor.cancel(jobIds[0] ?? 'job_0000000000');
    world.release();
    await world.settle();

    const rows = readAll(world.frames);
    expect(rows.map((row) => row.id)).toEqual(
      jobIds.slice(1).map((id) => world.jobs.findById(id)?.frameId),
    );
    expect(rows.map(isMainFrame)).toEqual([true, false]);
    expect(cardsOf(rows).size).toBe(1);
  });

  it('puts the seeds a raise adds, and a cancelled seed put back, into the same card', async () => {
    const world = heldWorld();
    const { turnId, jobIds } = await world.submit(THREE);
    await world.arrived;
    world.executor.cancel(jobIds[2] ?? 'job_0000000000');

    const more = await world.more({ turnId, count: 2 });
    const back = await world.more({ turnId, seeds: [7] });
    world.release();
    await world.settle();

    const founded = world.jobs.findById(jobIds[0] ?? 'job_0000000000')?.cardId;
    const added = [...more.jobIds, ...back.jobIds].map((id) => world.jobs.findById(id));
    expect(added.every((job) => job?.cardId === founded && job?.batch === true)).toBe(true);
    const rows = readAll(world.frames);
    expect(rows).toHaveLength(5);
    expect(cardsOf(rows).size).toBe(1);
    expect(rows.filter(isMainFrame)).toHaveLength(1);
    expect(rows[0] && isMainFrame(rows[0])).toBe(true);
  });

  it('gives a request of one seed that is raised a card: its waiting seed and the new ones fill it', async () => {
    const world = heldWorld();
    await world.submit({ ...REQUEST, seeds: [4] });
    await world.arrived;
    const waiting = await world.submit({ ...REQUEST, seeds: [5] });

    const more = await world.more({ turnId: waiting.turnId, count: 2 });
    world.release();
    await world.settle();

    const [first, ...rest] = readAll(world.frames);
    expect(first).not.toHaveProperty('cardId');
    expect(rest).toHaveLength(3);
    expect(cardsOf(rest).size).toBe(1);
    expect(rest.filter(isMainFrame)).toHaveLength(1);
    expect(more.jobIds).toHaveLength(2);
    expect(
      world.bus.events.some(
        (event) => event.type === 'job.updated' && event.data.id === waiting.jobIds[0],
      ),
    ).toBe(true);
  });

  it('joins a finished one-seed request’s frame as versions when it is raised by seeds', async () => {
    const { submit, more, settle, frames } = setupGeneration();
    const { turnId } = await submit({ ...REQUEST, seeds: [5] });
    await settle();
    const [only] = frames.rows;

    await more({ turnId, seeds: [6, 7] });
    await settle();

    const rows = readAll(frames);
    expect(rows).toHaveLength(3);
    expect(cardsOf(rows)).toEqual(new Set([only?.id]));
    expect(rows.map(isMainFrame)).toEqual([true, false, false]);
  });
});
