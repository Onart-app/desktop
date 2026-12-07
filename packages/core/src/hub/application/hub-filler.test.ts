import { describe, expect, it } from 'vitest';

import { fakeSha, hubError, makeProbeHub } from '../testing/index.ts';
import { FILL_CAP } from './hub-filler.ts';

/** Lets the workers run until they wait on something outside (a held call, a sleep). */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

type Hub = ReturnType<typeof makeProbeHub>;

/** Seeds the repos and returns their list entries, as the list call would hand them to the filler. */
const listed = (hub: Hub, ...ids: string[]) => ids.map((id) => hub.seed(id));
const one = (hub: Hub) => listed(hub, 'a/one');
const settle = (hub: Hub): Promise<void> => hub.filler.settled();
const repoCalls = (hub: Hub): number =>
  hub.client.calls.filter((call) => call.startsWith('repo:')).length;

describe('the filler reads details and headers', () => {
  it('fetches a repo’s detail and its headers into the cache, and nothing twice', async () => {
    const hub = makeProbeHub();
    const repos = [hub.seed('a/one', ['a.bin', 'b.bin'])];

    hub.filler.enqueue('probe', repos);
    await settle(hub);
    hub.filler.enqueue('probe', repos);
    await settle(hub);

    expect(hub.client.calls).toEqual(['repo:a/one', 'header:a/one:a.bin', 'header:a/one:b.bin']);
    expect(hub.cache.repos.get('a/one')?.data.repo.sha).toBeDefined();
    expect(hub.cache.headers.get(fakeSha('a/one/a.bin'))?.data).toBe('header of a.bin');
  });

  it('reads only the files the catalog chose', async () => {
    const hub = makeProbeHub({ headerCap: 2 });

    hub.filler.enqueue('probe', [
      hub.seed('a/many', ['a.bin', 'b.bin', 'c.bin', 'd.bin', 'e.txt']),
    ]);
    await settle(hub);

    expect(hub.client.calls.filter((call) => call.startsWith('header:'))).toEqual([
      'header:a/many:a.bin',
      'header:a/many:b.bin',
    ]);
  });

  it('skips a file that errors and goes on with the next', async () => {
    const hub = makeProbeHub();
    const repos = [hub.seed('a/odd', ['a.bin', 'b.bin'])];
    delete hub.client.content.headers['a/odd:a.bin'];

    hub.filler.enqueue('probe', repos);
    await settle(hub);

    expect(hub.cache.headers.has(fakeSha('a/odd/a.bin'))).toBe(false);
    expect(hub.cache.headers.get(fakeSha('a/odd/b.bin'))?.data).toBe('header of b.bin');
  });

  it('stops reading a repo’s headers when it is gated', async () => {
    const hub = makeProbeHub();
    const repos = [hub.seed('a/gated', ['a.bin', 'b.bin'])];
    const repo = hub.client.content.repos['a/gated'];
    if (repo === undefined) {
      throw new Error('not seeded');
    }
    await hub.cache.putRepo('a/gated', { at: hub.clock.now().getTime(), data: { repo } });
    hub.client.fail(hubError('gated'));

    hub.filler.enqueue('probe', repos);
    await settle(hub);

    expect(hub.client.calls).toEqual(['header:a/gated:a.bin']);
  });

  it('reads two repos at a time', async () => {
    const hub = makeProbeHub();
    const repos = listed(hub, 'a/1', 'a/2', 'a/3', 'a/4', 'a/5');
    const release = hub.client.hold('repo');

    hub.filler.enqueue('probe', repos);
    await tick();
    release();
    await settle(hub);

    expect(hub.client.peak.repo).toBe(2);
    expect(repoCalls(hub)).toBe(5);
  });

  it('queues a repo once while it is waiting', async () => {
    const hub = makeProbeHub();
    const repos = one(hub);
    const release = hub.client.hold('repo');

    hub.filler.enqueue('probe', repos);
    hub.filler.enqueue('probe', repos);
    release();
    await settle(hub);

    expect(repoCalls(hub)).toBe(1);
  });
});

describe('the filler follows the view', () => {
  it('drops the repos of a view that waited when a new view comes, and lets the ones in flight finish', async () => {
    const hub = makeProbeHub();
    const repos = listed(hub, 'a/1', 'a/2', 'a/3', 'a/4', 'a/5');
    const release = hub.client.hold('repo');
    hub.filler.enqueue('probe', repos);
    await tick();

    hub.filler.enqueue('probe', repos.slice(4));
    release();
    await settle(hub);

    expect(hub.client.calls.filter((call) => call.startsWith('repo:'))).toEqual([
      'repo:a/1',
      'repo:a/2',
      'repo:a/5',
    ]);
  });

  it('adds a repo asked for beside the view, which keeps what it waits for', async () => {
    const hub = makeProbeHub();
    const repos = listed(hub, 'a/1', 'a/2', 'a/3', 'a/4');
    const release = hub.client.hold('repo');
    hub.filler.enqueue('probe', repos.slice(0, 3));
    await tick();

    hub.filler.enqueue('probe', repos.slice(3), { keep: true });
    release();
    await settle(hub);

    expect(repoCalls(hub)).toBe(4);
  });

  it('takes the first FILL_CAP repos of a view and no more', async () => {
    const hub = makeProbeHub();
    const repos = listed(hub, ...Array.from({ length: FILL_CAP + 5 }, (_, n) => `a/${String(n)}`));

    hub.filler.enqueue('probe', repos);
    await settle(hub);

    expect(repoCalls(hub)).toBe(FILL_CAP);
  });
});

describe('the filler is polite to the rate limit', () => {
  it('waits for the window to reset when few calls are left', async () => {
    const hub = makeProbeHub();
    const repos = one(hub);
    hub.client.setRate({ remaining: 50, resetAt: hub.clock.now().getTime() + 30_000 });

    hub.filler.enqueue('probe', repos);
    await tick();
    hub.advance(29_000);
    await tick();
    expect(hub.client.calls).toEqual([]);
    hub.advance(1_000);
    await settle(hub);

    expect(hub.client.calls[0]).toBe('repo:a/one');
  });

  it('pauses for the time a 429 names, then carries on with the same repo', async () => {
    const hub = makeProbeHub();
    const repos = one(hub);
    hub.client.fail(hubError('rate-limited', { retryAt: hub.clock.now().getTime() + 10_000 }));

    hub.filler.enqueue('probe', repos);
    await tick();
    await tick();
    hub.client.fail(undefined);
    hub.advance(9_000);
    await tick();
    expect(hub.client.calls).toEqual(['repo:a/one']);
    hub.advance(1_000);
    await settle(hub);

    expect(hub.client.calls.filter((call) => call === 'repo:a/one')).toHaveLength(2);
    expect(hub.cache.repos.has('a/one')).toBe(true);
  });

  it('does not pause the others for a repo that answers 404', async () => {
    const hub = makeProbeHub({ retryMs: 60_000 });
    const repos = listed(hub, 'a/gone', 'a/1', 'a/2', 'a/3');
    delete hub.client.content.repos['a/gone'];

    hub.filler.enqueue('probe', repos);
    await settle(hub);

    expect(['a/1', 'a/2', 'a/3'].map((id) => hub.cache.repos.has(id))).toEqual([true, true, true]);
    expect(hub.cache.repos.has('a/gone')).toBe(false);
  });

  it('drops a repo when the network is down and pauses; a later enqueue works', async () => {
    const hub = makeProbeHub({ retryMs: 60_000 });
    const repos = one(hub);
    hub.client.fail(hubError('offline'));

    hub.filler.enqueue('probe', repos);
    await settle(hub);
    expect(hub.cache.repos.has('a/one')).toBe(false);

    hub.client.fail(undefined);
    hub.filler.enqueue('probe', repos);
    hub.advance(60_000);
    await settle(hub);
    expect(hub.cache.repos.has('a/one')).toBe(true);
  });
});

describe('onChanged', () => {
  it('fires at once for the first change, then at most every two seconds', async () => {
    const hub = makeProbeHub();
    const repos = listed(hub, 'a/1', 'a/2', 'a/3');

    hub.filler.enqueue('probe', repos);
    await settle(hub);

    expect(hub.changed).toEqual(['probe']);
    hub.advance(1_999);
    expect(hub.changed).toEqual(['probe']);
    hub.advance(1);
    expect(hub.changed).toEqual(['probe', 'probe']);
    hub.advance(10_000);
    expect(hub.changed).toHaveLength(2);
  });
});

describe('stop', () => {
  it('aborts a call in flight and resolves without releasing it', async () => {
    const hub = makeProbeHub();
    const repos = one(hub);
    hub.client.hold('repo');
    hub.filler.enqueue('probe', repos);
    await tick();

    await hub.filler.stop();

    expect(hub.client.calls).toEqual(['repo:a/one']);
    hub.filler.enqueue('probe', repos);
    await hub.filler.settled();
    expect(hub.client.calls).toEqual(['repo:a/one']);
  });

  it('wakes a filler that sleeps through a pause', async () => {
    const hub = makeProbeHub();
    const repos = one(hub);
    hub.client.setRate({ remaining: 0, resetAt: hub.clock.now().getTime() + 600_000 });
    hub.filler.enqueue('probe', repos);
    await tick();

    await hub.filler.stop();

    expect(hub.client.calls).toEqual([]);
    expect(hub.timers.pending()).toBe(0);
  });
});
