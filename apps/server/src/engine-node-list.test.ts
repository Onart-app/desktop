import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { GGUF_TWINS } from '@onart/contracts';
import { makeSqliteEventBus, openStudioDatabase, systemClock } from '@onart/infra';
import { afterEach, describe, expect, it } from 'vitest';

import { engineNodeList, makeGgufFlag, makeNobgFlag } from './engine-node-list.ts';

import type { EngineNodeList } from '@onart/infra';

const homes: string[] = [];
afterEach(async () => {
  await Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true })));
});

const COMMIT = 'c'.repeat(40);
const LOCK = 'd'.repeat(64);

/** An engine home with an install record and a captured node list that has the pack's loaders, or only the stock ones. */
const homeWith = async (pack: boolean): Promise<string> => {
  const home = await mkdtemp(join(tmpdir(), 'gguf-flag-'));
  homes.push(home);
  await mkdir(home, { recursive: true });
  await writeFile(
    join(home, 'install.json'),
    JSON.stringify({ comfyui: { commit: COMMIT }, lock: { sha256: LOCK } }),
  );
  const classes = Object.keys(GGUF_TWINS).concat(pack ? Object.values(GGUF_TWINS) : []);
  const specs = Object.fromEntries(
    classes.map((name) => [name, { input: { required: {} }, output: ['MODEL'] }]),
  );
  await writeFile(
    join(home, 'node-list.json'),
    JSON.stringify({
      commit: COMMIT,
      lockSha256: LOCK,
      capturedAt: new Date(0).toISOString(),
      list: { comfyui: 'v0.44.2', classes, apiNodes: [], specs },
    }),
  );
  return home;
};

describe('whether the engine in use has the GGUF pack', () => {
  it('reads false until the home is looked at, then true and tells; a home without the pack reads false', async () => {
    const withPack = await homeWith(true);
    const without = await homeWith(false);
    let home = withPack;
    let told = 0;
    let moved = (): void => undefined;
    const flag = makeGgufFlag(
      () => home,
      () => {
        told += 1;
        moved();
      },
      { now: () => 0 },
    );
    const arrived = new Promise<void>((resolve) => {
      moved = resolve;
    });
    expect(flag()).toBe(false); // nothing is known of the home yet: no pack
    await arrived;
    expect(told).toBe(1);
    expect(flag()).toBe(true);
    home = without;
    expect(flag()).toBe(false); // a home with no pack reads false at once
  });

  it('reads the nobg node from the running engine when the captured list lacks it, and keeps that for the home after the engine stops', async () => {
    const stale = { id: 'old', info: { specs: {} } } as unknown as EngineNodeList;
    let port: number | undefined;
    let clock = 0;
    let told = 0;
    let moved = (): void => undefined;
    const flag = makeNobgFlag(
      () => 'home',
      () => {
        told += 1;
        moved();
      },
      { port: () => port, probe: { has: (asked) => Promise.resolve(asked === 7) } },
      { now: () => clock, read: () => Promise.resolve(stale) },
    );
    const settle = (): Promise<void> =>
      new Promise<void>((resolve) => {
        moved = resolve;
        flag();
        setImmediate(resolve);
      });

    await settle(); // the list says no and no engine runs: no node
    expect(flag()).toBe(false);
    expect(told).toBe(0);

    port = 7;
    clock += 10_000;
    await new Promise<void>((resolve) => {
      moved = resolve;
      flag(); // a new look asks the engine that is up
    });
    expect(told).toBe(1);
    expect(flag()).toBe(true);

    port = undefined; // the engine stopped; its pack files stay in the home
    clock += 10_000;
    expect(flag()).toBe(true);
  });

  it('a studio that stops while its look is reading closes its database and publishes nothing after it', async () => {
    const home = await homeWith(true);
    const dir = await mkdtemp(join(tmpdir(), 'gguf-flag-db-'));
    homes.push(dir);
    const database = openStudioDatabase({ file: join(dir, 'studio.db'), clock: systemClock });
    const bus = makeSqliteEventBus({ db: database.db, clock: systemClock });
    const stopping = new AbortController();
    const lost: unknown[] = [];
    const lose = (reason: unknown): void => {
      lost.push(reason);
    };
    process.on('unhandledRejection', lose);
    try {
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let started = (): void => undefined;
      const reading = new Promise<void>((resolve) => {
        started = resolve;
      });
      let read: Promise<EngineNodeList> | undefined;
      let published = 0;
      const flag = makeGgufFlag(
        () => home,
        () => {
          published += 1;
          bus.publish({ type: 'models.catalog-changed', data: {} });
        },
        {
          now: () => 0,
          stopping: stopping.signal,
          read: (where) => {
            started();
            read = held.then(() => engineNodeList(where));
            return read;
          },
        },
      );
      flag(); // the look starts and is held in its read
      await reading;
      stopping.abort(); // the studio's stop: first the signal, then the database
      database.close();
      release();
      await read;
      // the look's answer settles in the turns after its read; this turn comes after them
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
      expect(published).toBe(0);
    } finally {
      process.off('unhandledRejection', lose);
    }
    expect(lost).toEqual([]);
  });
});
