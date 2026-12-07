import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { REQUEST, setupGeneration as setup } from '../../testing/generation-world.ts';

import type { GenerationRequest, JobId, ProviderPrice } from '@onart/contracts';

const REMOTE: GenerationRequest = { ...REQUEST, model: 'fake-remote', seeds: [7] };
const PER_IMAGE: ProviderPrice = { amount: 0.025, unit: 'image', currency: 'USD' };
const PER_MEGAPIXEL: ProviderPrice = { amount: 0.025, unit: 'megapixel', currency: 'USD' };

/** A hold the test releases by hand. */
const manualHold = () => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { hold: () => held, release };
};

/** Lets the lane and the run take their steps until `done` holds. */
const until = async (done: () => boolean): Promise<void> => {
  while (!done()) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

describe('the price and the monthly limit of a remote model', () => {
  it('holds the estimate of a 2048 px frame at a price per megapixel on its job: four units', async () => {
    const { submit, jobs } = setup({ remote: {}, spend: { price: PER_MEGAPIXEL } });

    const { jobIds } = await submit({ ...REMOTE, aspect: { width: 2048, height: 2048 } });

    expect(jobIds.map((id) => jobs.findById(id)?.estimate)).toEqual([0.1]);
  });

  it('refuses a request that would pass what is left of the limit, and stores nothing', async () => {
    const world = setup({ remote: {}, spend: { limit: 1, spent: 0.95, price: PER_IMAGE } });

    const refused: unknown = await world
      .submit({ ...REMOTE, seeds: { count: 4 } })
      .catch((reason: unknown) => reason);

    expect(refused).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'spend-limit', price: 0.1, left: 0.05, currency: 'USD' },
    });
    expect(world.turns.rows).toEqual([]);
    expect(world.jobs.records).toEqual([]);
    expect(world.bus.events).toEqual([]);
  });

  it('refuses a request while a limit is set and the price is not known, and judges nothing with no limit', async () => {
    const limited = setup({ remote: {}, spend: { limit: 5 } });
    await expect(limited.submit(REMOTE)).rejects.toMatchObject({
      details: { reason: 'price-unknown' },
    });
    expect(limited.turns.rows).toEqual([]);

    const free = setup({ remote: {}, spend: {} });
    const { jobIds } = await free.submit(REMOTE);
    expect(jobIds.map((id) => free.jobs.findById(id)?.estimate)).toEqual([undefined]);
  });

  it('refuses a size its price table does not name as `price-unknown` under a limit, and still draws it with none', async () => {
    const quoted: ProviderPrice = {
      ...PER_IMAGE,
      sizes: [{ width: 64, height: 64, amount: 0.025 }],
    };
    const limited = setup({ remote: {}, spend: { limit: 5, price: quoted } });
    await expect(limited.submit(REMOTE)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'price-unknown' },
    });
    expect(limited.turns.rows).toEqual([]);

    const free = setup({ remote: {}, spend: { price: quoted } });
    const { jobIds } = await free.submit(REMOTE);
    expect(jobIds.map((id) => free.jobs.findById(id)?.estimate)).toEqual([undefined]);
  });

  it('stops the second of two queued frames at the limit before it is sent, and records the first', async () => {
    const { submit, settle, jobs, remoteEngine, spendEntries } = setup({
      remote: { used: { requestId: 'req-1' } },
      spend: { limit: 0.03, price: PER_IMAGE },
    });
    const first = await submit(REMOTE);
    const second = await submit({ ...REMOTE, seeds: [8] });

    await settle();

    expect(first.jobIds.map((id) => jobs.findById(id)?.state)).toEqual(['done']);
    expect(second.jobIds.map((id) => jobs.findById(id)?.state)).toEqual(['failed']);
    expect(second.jobIds.map((id) => jobs.findById(id)?.error)).toMatchObject([
      { code: 'CONFLICT', details: { reason: 'spend-limit' } },
    ]);
    expect(remoteEngine.calls.runs).toHaveLength(1);
    expect(spendEntries).toMatchObject([{ requestId: 'req-1', amount: 0.025, state: 'charged' }]);
  });

  it('writes one `maybe` entry for a call cut off after the provider accepted it, counted at its estimate', async () => {
    const gate = manualHold();
    const { submit, executor, remoteEngine, jobs, spendEntries } = setup({
      remote: { hold: gate.hold, progress: [{ phase: 'running', requestId: 'req-5' }] },
      spend: { limit: 1, price: PER_IMAGE },
    });
    const { jobIds } = await submit(REMOTE);
    await until(() => remoteEngine.calls.runs.length === 1);
    await until(() => jobIds.every((id) => jobs.findById(id)?.progress?.requestId === 'req-5'));

    await executor.stop();

    expect(spendEntries).toMatchObject([{ requestId: 'req-5', amount: 0.025, state: 'maybe' }]);
  });

  it('keeps one entry for a call the studio wrote down before sending, under the provider’s id once it answered', async () => {
    const answered = manualHold();
    const after = setup({
      remote: {
        hold: answered.hold,
        progress: [
          { phase: 'running', requestId: 'own-1' },
          { phase: 'running', requestId: 'req-7' },
        ],
      },
      spend: { limit: 1, price: PER_IMAGE },
    });
    const second = await after.submit(REMOTE);
    await until(() =>
      second.jobIds.every((id) => after.jobs.findById(id)?.progress?.requestId === 'req-7'),
    );
    await after.executor.stop();
    expect(after.spendEntries).toMatchObject([{ requestId: 'req-7', state: 'maybe' }]);
  });

  it('records the cost the provider settled the call at in place of the estimate, once', async () => {
    const { submit, settle, spendEntries } = setup({
      remote: { used: { requestId: 'req-9', cost: 0.04 } },
      spend: { limit: 1, price: PER_IMAGE },
    });
    await submit(REMOTE);

    await settle();

    expect(spendEntries).toMatchObject([{ requestId: 'req-9', amount: 0.04, state: 'charged' }]);
  });

  it('counts the quote of a running call of a quoting provider in the room another provider’s frame is judged against, until the call ends', async () => {
    const gate = manualHold();
    const world = setup({
      remote: {},
      quoted: {
        hold: gate.hold,
        progress: [
          { phase: 'running', quote: 0.04 },
          { phase: 'running', requestId: 'quoted-1' },
        ],
      },
      spend: { limit: 0.05, price: PER_IMAGE },
    });
    world.executor.pause(); // the frames are run by hand, together
    const jobOf = async (request: GenerationRequest): Promise<JobId> => {
      const [id] = (await world.submit(request)).jobIds;
      if (id === undefined) {
        throw new Error('the request made no job');
      }
      return id;
    };
    const quoted = await jobOf({ ...REMOTE, model: 'fake-quoted' });
    const priced = await jobOf({ ...REMOTE, seeds: [8] });
    const later = await jobOf({ ...REMOTE, seeds: [9] });
    const signal = new AbortController().signal;

    const quotedRun = world.run(quoted, signal);
    await until(() => world.jobs.findById(quoted)?.progress?.requestId === 'quoted-1');
    expect(await world.run(priced, signal)).toMatchObject({
      kind: 'failed',
      error: { code: 'CONFLICT', details: { reason: 'spend-limit', left: 0.01, price: 0.025 } },
    });

    gate.release();
    await quotedRun;
    await world.run(later, signal);
    expect(world.jobs.findById(later)?.state).toBe('done');
  });

  it('counts no call the provider refused after the studio had written it down', async () => {
    const { submit, settle, spendEntries } = setup({
      remote: {
        progress: [
          { phase: 'running', requestId: 'own-1' },
          { phase: 'running', notCharged: true },
        ],
        fail: () =>
          new AppError('PROVIDER_FAILED', 'no credit', {
            details: { provider: 'fal', reason: 'balance', status: 402 },
          }),
      },
      spend: { limit: 1, price: PER_IMAGE },
    });
    await submit(REMOTE);

    await settle();

    expect(spendEntries).toEqual([]);
  });

  it('writes no entry for a call the provider refused before it accepted it', async () => {
    const { submit, settle, spendEntries } = setup({
      remote: {
        fail: () =>
          new AppError('PROVIDER_FAILED', 'wrong key', {
            details: { provider: 'fal', reason: 'auth' },
          }),
      },
      spend: { limit: 1, price: PER_IMAGE },
    });
    await submit(REMOTE);

    await settle();

    expect(spendEntries).toEqual([]);
  });
});
