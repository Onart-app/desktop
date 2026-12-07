import { describe, expect, it } from 'vitest';

import { makeFixedClock, makeManualTimers } from '../../system/testing/index.ts';
import { makeFakeNetworkProbe, makeMemoryNetworkRecords } from '../testing/index.ts';
import {
  EMPTY_LOOKS,
  makeNetworkWatch,
  NETWORK_CHECK_MS,
  NETWORK_REREAD_MS,
} from './watch-network.ts';

import type { NetworkIdentity, NetworkRecord } from '../domain/network-record.ts';

const HOME: NetworkIdentity = { name: 'Home', gateway: 'aa-bb-cc-dd-ee-01' };
const CAFE: NetworkIdentity = { name: 'Cafe', gateway: 'aa-bb-cc-dd-ee-02' };

/** Lets the watch's queued work finish. */
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 30; turn += 1) {
    await Promise.resolve();
  }
};

/** `record` is what the record file holds (an empty one by default); `fresh` is a studio that never kept one. */
const world = (
  options: { record?: NetworkRecord; fresh?: boolean; on?: boolean; guarded?: boolean } = {},
) => {
  const probe = makeFakeNetworkProbe(HOME);
  const store = makeMemoryNetworkRecords(
    options.fresh === true ? undefined : (options.record ?? { known: [] }),
  );
  const timers = makeManualTimers();
  const clock = makeFixedClock('2026-11-06T10:00:00.000Z');
  const state = { on: options.on ?? true, guarded: options.guarded ?? false };
  const fingerprint = { value: 'a' };
  const changes: string[] = [];
  const errors: unknown[] = [];
  const writes = { fail: false };
  const watch = makeNetworkWatch({
    probe,
    store,
    timers,
    clock,
    signature: () => fingerprint.value,
    access: () => state,
    closeAccess: () => {
      if (writes.fail) {
        return Promise.reject(new Error('the setting cannot be written'));
      }
      state.on = false;
      changes.push('closed');
      return Promise.resolve();
    },
    onChange: () => changes.push('changed'),
    onError: (error) => errors.push(error),
  });
  return { probe, store, timers, clock, state, fingerprint, changes, errors, writes, watch };
};

/** One look of the watch: the timer comes due and the work it starts finishes. */
const look = async (w: ReturnType<typeof world>): Promise<void> => {
  w.timers.advance(NETWORK_CHECK_MS);
  await settle();
};

describe('the network watch', () => {
  it('closes access with a notice on a network it has not been used on, when no password guards it', async () => {
    const w = world();
    await w.watch.start();
    expect(w.state.on).toBe(false);
    expect(w.watch.notice()).toEqual({
      reason: 'unknown-network',
      network: 'Home',
      at: '2026-11-06T10:00:00.000Z',
    });
    expect(w.store.current.notice).toEqual(w.watch.notice());
    expect(w.changes).toEqual(['closed', 'changed']);
  });

  it('leaves access on with a password and knows the network from then on', async () => {
    const w = world({ guarded: true });
    await w.watch.start();
    expect(w.state.on).toBe(true);
    expect(w.watch.notice()).toBeUndefined();
    expect(w.store.current.known).toEqual([HOME]);
  });

  it('judges a network it knows as fine, and reads nothing while access is off', async () => {
    const known = world({ record: { known: [HOME] } });
    await known.watch.start();
    expect(known.state.on).toBe(true);

    const off = world({ on: false });
    await off.watch.start();
    expect(off.probe.reads()).toBe(0);
    expect(off.watch.notice()).toBeUndefined();
  });

  it('looks at the addresses every 15 s and reads the network only when they changed', async () => {
    const w = world({ record: { known: [HOME] } });
    await w.watch.start();
    expect(w.probe.reads()).toBe(1);

    w.timers.advance(NETWORK_CHECK_MS);
    await settle();
    expect(w.probe.reads()).toBe(1);

    w.probe.moveTo(CAFE);
    w.fingerprint.value = 'b';
    w.timers.advance(NETWORK_CHECK_MS);
    await settle();
    expect(w.probe.reads()).toBe(2);
    expect(w.state.on).toBe(false);
    expect(w.watch.notice()).toMatchObject({ network: 'Cafe' });
    await w.watch.stop();
  });

  it('keeps access as it is when the network cannot be read, and tries again at the next look', async () => {
    const w = world();
    w.probe.failing(true);
    await w.watch.start();
    expect(w.state.on).toBe(true);
    expect(w.errors).toHaveLength(1);

    w.probe.failing(false);
    w.timers.advance(NETWORK_CHECK_MS);
    await settle();
    expect(w.state.on).toBe(false);
    await w.watch.stop();
  });

  it('makes the network known and ends the notice when access is turned on', async () => {
    const w = world();
    await w.watch.start();
    expect(w.watch.notice()).toBeDefined();

    w.state.on = true;
    await w.watch.accessOn();
    expect(w.watch.notice()).toBeUndefined();
    expect(w.store.current).toEqual({ known: [HOME] });

    w.timers.advance(NETWORK_CHECK_MS);
    await settle();
    expect(w.state.on).toBe(true);
    await w.watch.stop();
  });

  it('leaves access to the user when it is turned on while a check reads the network, and the check does not hold access back', async () => {
    const w = world({ record: { known: [] } });
    const release = w.probe.hold();
    const start = w.watch.start();
    await settle();
    expect(w.probe.reads()).toBe(1); // the check holds the watch's turn, reading
    const learning = w.watch.accessOn(); // the user's act waits for that turn
    release();
    await Promise.all([start, learning]);
    expect(w.state.on).toBe(true);
    expect(w.watch.notice()).toBeUndefined();
    expect(w.store.current.known).toEqual([HOME]);
    await w.watch.stop();
  });

  it('reads again at the next looks when the probe finds no network after boot, and closes access with the notice that names no network once the bound is spent', async () => {
    const w = world({ record: { known: [HOME] } });
    await w.watch.start();
    w.probe.moveTo(undefined);
    w.fingerprint.value = 'b';
    for (let n = 1; n < EMPTY_LOOKS; n += 1) {
      await look(w);
      expect(w.state.on).toBe(true);
    }
    await look(w);
    expect(w.probe.reads()).toBe(1 + EMPTY_LOOKS);
    expect(w.state.on).toBe(false);
    expect(w.watch.notice()).toEqual({ reason: 'unknown-network', at: '2026-11-06T10:00:00.000Z' });
    expect(w.store.current.notice).toEqual(w.watch.notice());

    w.probe.moveTo(CAFE); // the gateway shows up in the neighbour table
    w.fingerprint.value = 'c';
    await look(w);
    expect(w.probe.reads()).toBe(1 + EMPTY_LOOKS); // access is off: nothing is read
    await w.watch.stop();
  });

  it('counts the reads that found no network across changing addresses, so a PC whose addresses keep changing still closes', async () => {
    const w = world({ record: { known: [HOME] } });
    await w.watch.start();
    w.probe.moveTo(undefined);
    for (let n = 1; n < EMPTY_LOOKS; n += 1) {
      w.fingerprint.value = `b${String(n)}`; // other addresses at every look
      await look(w);
      expect(w.state.on).toBe(true);
    }
    w.fingerprint.value = 'c';
    await look(w);
    expect(w.probe.reads()).toBe(1 + EMPTY_LOOKS);
    expect(w.state.on).toBe(false);
    expect(w.watch.notice()).toEqual({ reason: 'unknown-network', at: '2026-11-06T10:00:00.000Z' });
    await w.watch.stop();
  });

  it('keeps the door shut after a boot read that failed, and opens it once a later read finds the network known', async () => {
    const w = world({ record: { known: [HOME] } });
    w.probe.failing(true);
    await w.watch.start();
    expect(w.watch.held()).toBe(true);
    expect(w.state.on).toBe(true); // one failed read does not flip the setting
    expect(w.changes).toEqual([]);

    w.probe.failing(false);
    await look(w);
    expect(w.watch.held()).toBe(false);
    expect(w.state.on).toBe(true);
    expect(w.changes).toEqual(['changed']); // the door is told it may open

    const guarded = world({ record: { known: [HOME] }, guarded: true });
    guarded.probe.failing(true);
    await guarded.watch.start();
    expect(guarded.watch.held()).toBe(false); // a password guards the door: it opens as it always did
    await Promise.all([w.watch.stop(), guarded.watch.stop()]);
  });

  it('records the network of a studio from before the record when a later read finds it after a failed boot read', async () => {
    const upgraded = world({ fresh: true });
    upgraded.probe.failing(true);
    await upgraded.watch.start();
    upgraded.probe.failing(false);
    await look(upgraded);
    expect(upgraded.state.on).toBe(true);
    expect(upgraded.store.current).toEqual({ known: [HOME] });
    await upgraded.watch.stop();
  });

  it('stops reading a guarded network that stays unread, until the addresses change', async () => {
    const w = world({ record: { known: [HOME] }, guarded: true });
    w.probe.failing(true);
    await w.watch.start();
    for (let n = 0; n < 4; n += 1) {
      await look(w);
    }
    expect(w.probe.reads()).toBe(2); // the boot read and one more, then it waits
    expect(w.state.on).toBe(true);
    expect(w.watch.notice()).toBeUndefined();

    w.fingerprint.value = 'b';
    await look(w);
    expect(w.probe.reads()).toBe(3);
    await w.watch.stop();
  });

  it('keeps access with a password when the bound is spent, and asks no more until the addresses change', async () => {
    const w = world({ record: { known: [HOME] }, guarded: true });
    await w.watch.start();
    w.probe.moveTo(undefined);
    w.fingerprint.value = 'b';
    for (let n = 0; n < EMPTY_LOOKS + 2; n += 1) {
      await look(w);
    }
    expect(w.probe.reads()).toBe(1 + EMPTY_LOOKS);
    expect(w.state.on).toBe(true);
    expect(w.watch.notice()).toBeUndefined();

    w.probe.moveTo(CAFE);
    w.fingerprint.value = 'c';
    await look(w);
    expect(w.store.current.known).toEqual([CAFE, HOME]);
    await w.watch.stop();
  });

  it('closes access on the look that finally finds the gateway, within the bound', async () => {
    const w = world({ record: { known: [HOME] } });
    await w.watch.start();
    w.probe.moveTo(undefined);
    w.fingerprint.value = 'b';
    await look(w);
    expect(w.state.on).toBe(true);
    w.probe.moveTo(CAFE);
    await look(w);
    expect(w.state.on).toBe(false);
    expect(w.watch.notice()).toMatchObject({ network: 'Cafe' });
    await w.watch.stop();
  });

  it('learns the first network the looks read when access is turned on while none can be read, and judges the networks after it as any', async () => {
    const quiet = world({ on: false });
    await quiet.watch.start();
    quiet.probe.moveTo(undefined);
    quiet.state.on = true;
    await quiet.watch.accessOn();
    expect(quiet.store.current).toEqual({ known: [] }); // a record exists, no network in it
    quiet.probe.moveTo(CAFE);
    await look(quiet);
    expect(quiet.state.on).toBe(true);
    expect(quiet.watch.notice()).toBeUndefined();
    expect(quiet.store.current.known).toEqual([CAFE]);

    quiet.probe.moveTo(HOME);
    quiet.fingerprint.value = 'b';
    await look(quiet);
    expect(quiet.state.on).toBe(false);
    expect(quiet.watch.notice()).toMatchObject({ network: 'Home' });

    const failing = world({ on: false });
    await failing.watch.start();
    failing.probe.failing(true);
    failing.state.on = true;
    await failing.watch.accessOn();
    failing.probe.failing(false);
    await look(failing);
    expect(failing.state.on).toBe(true);
    expect(failing.store.current.known).toEqual([HOME]);
    await Promise.all([quiet.watch.stop(), failing.watch.stop()]);
  });

  it('closes access with the notice that names no network when none is read within the bounds after it was turned on', async () => {
    const none = world({ on: false });
    await none.watch.start();
    none.probe.moveTo(undefined);
    none.state.on = true;
    await none.watch.accessOn(); // the first of the EMPTY_LOOKS reads
    for (let n = 2; n < EMPTY_LOOKS; n += 1) {
      await look(none);
      expect(none.state.on).toBe(true);
    }
    await look(none);
    expect(none.state.on).toBe(false);
    expect(none.watch.notice()).toEqual({
      reason: 'unknown-network',
      at: '2026-11-06T10:00:00.000Z',
    });

    const failing = world({ on: false });
    await failing.watch.start();
    failing.probe.failing(true);
    failing.state.on = true;
    await failing.watch.accessOn();
    expect(failing.state.on).toBe(true);
    await look(failing);
    expect(failing.state.on).toBe(false);
    expect(failing.watch.notice()).not.toHaveProperty('network');

    const guarded = world({ on: false, guarded: true });
    await guarded.watch.start();
    guarded.probe.moveTo(undefined);
    guarded.state.on = true;
    await guarded.watch.accessOn();
    for (let n = 0; n < EMPTY_LOOKS; n += 1) {
      await look(guarded);
    }
    expect(guarded.state.on).toBe(true);
    await Promise.all([none.watch.stop(), failing.watch.stop(), guarded.watch.stop()]);
  });

  it('fails closed: no network found at boot, or a read that fails twice in a row, closes access with a notice that names no network', async () => {
    const none = world({ record: { known: [HOME] } });
    none.probe.moveTo(undefined);
    await none.watch.start();
    expect(none.state.on).toBe(false);
    expect(none.watch.notice()).toEqual({
      reason: 'unknown-network',
      at: '2026-11-06T10:00:00.000Z',
    });
    expect(none.store.current.notice).toEqual(none.watch.notice());

    const unread = world({ record: { known: [HOME] } });
    unread.probe.failing(true);
    await unread.watch.start();
    expect(unread.state.on).toBe(true);
    await look(unread);
    expect(unread.state.on).toBe(false);
    expect(unread.watch.notice()).toMatchObject({ reason: 'unknown-network' });
    expect(unread.watch.notice()).not.toHaveProperty('network');

    const guarded = world({ guarded: true });
    guarded.probe.moveTo(undefined);
    await guarded.watch.start();
    expect(guarded.state.on).toBe(true);
    expect(guarded.watch.notice()).toBeUndefined();
    await Promise.all([none.watch.stop(), unread.watch.stop(), guarded.watch.stop()]);
  });

  it('shows the notice and closes again at the next look when the setting cannot be written', async () => {
    const w = world();
    w.writes.fail = true;
    await w.watch.start();
    expect(w.state.on).toBe(true);
    expect(w.errors).toHaveLength(1);
    expect(w.watch.notice()).toMatchObject({ network: 'Home' });
    expect(w.store.current.notice).toEqual(w.watch.notice());

    w.writes.fail = false;
    await look(w);
    expect(w.state.on).toBe(false);
    expect(w.changes).toEqual(['changed', 'closed', 'changed']);
    await w.watch.stop();
  });

  it('reads the network in full every 5 minutes with no password, and leaves it to the addresses with one', async () => {
    const open = world({ record: { known: [HOME] } });
    await open.watch.start();
    open.probe.moveTo(CAFE); // the same addresses: nothing shows a change
    await look(open);
    expect(open.probe.reads()).toBe(1);
    open.clock.set(
      new Date(Date.parse('2026-11-06T10:00:00.000Z') + NETWORK_REREAD_MS).toISOString(),
    );
    await look(open);
    expect(open.probe.reads()).toBe(2);
    expect(open.state.on).toBe(false);

    const guarded = world({ record: { known: [HOME] }, guarded: true });
    await guarded.watch.start();
    guarded.probe.moveTo(CAFE);
    guarded.clock.set('2026-11-06T11:00:00.000Z');
    await look(guarded);
    expect(guarded.probe.reads()).toBe(1);
    await Promise.all([open.watch.stop(), guarded.watch.stop()]);
  });

  it('records the network of a studio that kept no record as known at the first start, and a fresh install keeps none until access is turned on, read or not', async () => {
    const upgraded = world({ fresh: true });
    await upgraded.watch.start();
    expect(upgraded.state.on).toBe(true);
    expect(upgraded.watch.notice()).toBeUndefined();
    expect(upgraded.store.current).toEqual({ known: [HOME] });

    const fresh = world({ fresh: true, on: false });
    await fresh.watch.start();
    expect(fresh.probe.reads()).toBe(0);
    expect(fresh.store.kept()).toBe(false);
    fresh.state.on = true;
    fresh.probe.failing(true);
    await fresh.watch.accessOn();
    expect(fresh.store.kept()).toBe(true);
    await Promise.all([upgraded.watch.stop(), fresh.watch.stop()]);
  });

  it('keeps the notice a stopped studio left, until access is turned on again', async () => {
    const notice = {
      reason: 'unknown-network' as const,
      network: 'Cafe',
      at: '2026-11-05T09:00:00.000Z',
    };
    const w = world({ record: { known: [], notice }, on: false });
    await w.watch.start();
    expect(w.watch.notice()).toEqual(notice);
    await w.watch.stop();
  });
});
