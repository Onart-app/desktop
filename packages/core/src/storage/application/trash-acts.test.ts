import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { isInsideFolder } from '../../processes/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { idOf } from '../../testing/frame-actions-world.ts';
import { makeManualTimers, settle } from '../../testing/index.ts';
import { frameOf, setupMove, T1 } from '../../testing/move-world.ts';
import { makeFakeDriveProbe } from '../testing/index.ts';
import { DAY_MS, makeTrashActs } from './trash-acts.ts';
import { makeStorageCount } from './storage-count.ts';
import { makeTrashSweep } from './trash-sweep.ts';

import type { MoveWorld } from '../../testing/move-world.ts';
import type { PlaceSpec } from '../domain/usage.ts';
import type { PurgeFrames } from '../../frames/index.ts';
import type { FrameId, TrashAfterDays } from '@onart/contracts';

const TRASH = 'E:\\gallery\\_trash';
const T0 = Date.parse('2026-10-01T09:00:00.000Z');
const trashPlace: PlaceSpec = {
  kind: 'trash',
  label: '_trash',
  path: TRASH,
  readOnly: false,
  owner: 'studio',
};

/** Frames 1 to 3 of one project, the studio's trash counted by the files that lie in the fake disk. */
const world = (
  options: { places?: PlaceSpec[]; purge?: PurgeFrames; recount?: () => Promise<void> } = {},
) => {
  /** The frames a job reads: filled after the trash, which refuses them. */
  const busy: FrameId[] = [];
  const moved: MoveWorld = setupMove(
    [1, 2, 3].map((n) => frameOf(n, T1)),
    { inUse: busy },
  );
  const errors: unknown[] = [];
  const asked: unknown[] = [];
  const count = makeStorageCount({
    walker: {
      walk: (folder) => {
        const files = [...moved.memory.disk.keys()].filter((path) => isInsideFolder(path, folder));
        return Promise.resolve({ bytes: files.length * 10, files: files.length, complete: true });
      },
    },
    drives: makeFakeDriveProbe({}),
    places: () => Promise.resolve(options.places ?? [trashPlace]),
    frames: moved.repo,
    clock: moved.clock,
    timers: makeManualTimers(),
    bus: moved.bus,
    onError: (error) => errors.push(error),
  });
  const acts = makeTrashActs({
    frames: moved.repo,
    purge:
      options.purge ??
      ((input) => {
        asked.push(input);
        return moved.purgeFrames(input);
      }),
    places: () => Promise.resolve(options.places ?? [trashPlace]),
    count: options.recount === undefined ? count : { ...count, recount: options.recount },
    clock: moved.clock,
    onError: (error) => errors.push(error),
  });
  /** Trashes frames `ids` as the clock stood at `at` (epoch ms). */
  const trashAt = async (at: number, ...ids: number[]): Promise<void> => {
    moved.clock.set(new Date(at).toISOString());
    await moved.trashFrames({ ids: ids.map(idOf) });
  };
  const status = (n: number) => moved.repo.findById(idOf(n))?.status;
  return { moved, count, acts, errors, asked, busy, trashAt, status };
};

describe('emptying the trashes', () => {
  it('deletes every trashed frame through the frames’ purge and counts the trashes at nothing, leaving a live frame alone', async () => {
    const w = world();
    await w.trashAt(T0, 1, 2);
    await w.count.recount(['trash']);
    expect(w.count.places()[0]).toMatchObject({ items: 2, bytes: 40 });

    const emptied = await w.acts.emptyTrash();
    await w.count.recount(['trash']); // the count of the trashes runs in the background, after the answer

    expect(emptied).toEqual({ purged: 2, left: 0 });
    expect([1, 2, 3].map(w.status)).toEqual(['purged', 'purged', 'active']);
    expect(w.count.places()[0]).toMatchObject({ items: 0, bytes: 0 });
  });

  it('answers without waiting for the count of the trashes, which may stand behind a long walk', async () => {
    const w = world({ recount: () => new Promise(() => undefined) });
    await w.trashAt(T0, 1);

    expect(await w.acts.emptyTrash()).toEqual({ purged: 1, left: 0 });
  });

  it('leaves the frame a running job reads in the trash and deletes the rest', async () => {
    const w = world();
    await w.trashAt(T0, 1, 2, 3);
    w.busy.push(idOf(2));

    const emptied = await w.acts.emptyTrash();

    expect(emptied).toEqual({ purged: 2, left: 1 });
    expect([1, 2, 3].map(w.status)).toEqual(['purged', 'trashed', 'purged']);
  });

  it('never sends the frames that lie in a read-only place to the purge', async () => {
    const w = world({
      places: [trashPlace, { ...trashPlace, kind: 'project', path: 'E:\\gallery', readOnly: true }],
    });
    await w.trashAt(T0, 1, 2);

    const emptied = await w.acts.emptyTrash();

    expect(emptied).toEqual({ purged: 0, left: 2 });
    expect(w.asked).toEqual([]);
    expect(w.moved.memory.disk.has(`${TRASH}\\pic1.png`)).toBe(true);
  });

  it('stops at once when the gallery is moving, deleting nothing', async () => {
    const calls: unknown[] = [];
    const w = world({
      purge: (input) => {
        calls.push(input);
        return Promise.reject(conflictRefusal('moving', 'moving'));
      },
    });
    await w.trashAt(T0, 1, 2, 3);

    const refusal: unknown = await w.acts.emptyTrash().catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(AppError);
    expect(calls).toHaveLength(1);
    expect([1, 2, 3].map(w.status)).toEqual(['trashed', 'trashed', 'trashed']);
  });
});

describe('the period of the trash', () => {
  it('deletes what entered the trash more than the period ago, keeps the younger, and with no period deletes nothing', async () => {
    const w = world();
    await w.trashAt(T0, 1);
    await w.trashAt(T0 + 2 * DAY_MS, 2);
    w.moved.clock.set(new Date(T0 + 31 * DAY_MS).toISOString()); // frame 1 lies 31 days, frame 2 29 days

    expect(await w.acts.sweep(null)).toEqual({ purged: 0, bytes: undefined });
    expect([1, 2].map(w.status)).toEqual(['trashed', 'trashed']);

    const swept = await w.acts.sweep(30);

    expect(swept.purged).toBe(1);
    expect([1, 2].map(w.status)).toEqual(['purged', 'trashed']);
  });

  it('checks once at start and then each day, reading the period as it stands then', async () => {
    const w = world();
    await w.trashAt(T0, 1);
    w.moved.clock.set(new Date(T0 + 40 * DAY_MS).toISOString());
    const timers = makeManualTimers();
    let days: TrashAfterDays = null;
    const swept: number[] = [];
    const sweep = makeTrashSweep({
      acts: w.acts,
      days: () => days,
      timers,
      onSwept: (report) => swept.push(report.purged),
      onError: (error) => w.errors.push(error),
    });

    sweep.start();
    await settle();
    expect(w.status(1)).toBe('trashed');

    days = 30;
    timers.advance(DAY_MS);
    await sweep.stop();

    expect(w.status(1)).toBe('purged');
    expect(swept).toEqual([1]);
  });
});
