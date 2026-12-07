import { describe, expect, it } from 'vitest';

import { fakeImageBytes } from '../../testing/index.ts';
import { setup } from '../../testing/postprocess-world.ts';

import type { EnginePart } from '../../memory/index.ts';

describe('postprocess.run for whiten', () => {
  it('makes a child frame with no engine, no part and no place on the GPU lane', async () => {
    const part: EnginePart = { key: 'upscaler:0000000000000001', role: 'upscaler', class: 'X' };
    const { submit, settle, source, engine, jobs, frames, bus, scheduler } = setup({
      memory: { parts: [part] },
    });
    const parent = await source();
    const ran = engine.calls.runs.length;
    const events: string[] = [];
    bus.subscribe((event) => {
      events.push(event.type === 'job.updated' ? `job:${event.data.state}` : event.type);
    });

    const result = await submit({ frameId: parent.id, kind: 'whiten', ifNotLoaded: 'refuse' });
    await settle();

    expect(result.waitingFor).toBeUndefined();
    expect(engine.calls.posts).toEqual([]); // the engine was never asked
    expect(engine.calls.runs).toHaveLength(ran);
    expect(scheduler.status()).toMatchObject({ running: null, queued: 0 });
    expect(jobs.records.at(-1)?.job).toMatchObject({ state: 'done', mode: 'whiten' });
    expect(events).toEqual([
      'turn.created',
      'job:queued',
      'job:starting',
      'job:running',
      'frame.created',
      'job:done',
    ]);
    expect(frames.rows.at(-1)).toMatchObject({
      parentId: parent.id,
      mode: 'whiten',
      model: 'fake-model',
      width: 512,
      height: 512,
      transparent: false,
      files: { image: { win: 'E:\\out\\red-scarf_fake_standard_s5_white.png' } },
    });
  });

  it('answers a second request from the cache and runs again with force', async () => {
    const { submit, settle, source, jobs, frames } = setup();
    const parent = await source();
    await submit({ frameId: parent.id, kind: 'whiten' });
    await settle();

    const again = await submit({ frameId: parent.id, kind: 'whiten' });
    expect(again.cached).toHaveLength(1);
    expect(jobs.records.at(-1)?.job.state).toBe('cached');

    await submit({ frameId: parent.id, kind: 'whiten', force: true });
    await settle();
    expect(frames.rows.filter((frame) => frame.mode === 'whiten')).toHaveLength(2);
  });

  it('a cancel takes a waiting whiten off: it never runs', async () => {
    const { submit, settle, source, jobs, frames, cancelLocal } = setup();
    const parent = await source();

    const { jobIds } = await submit({ frameId: parent.id, kind: 'whiten' });
    expect(jobIds.map(cancelLocal)).toEqual([true]);
    await settle();

    expect(jobs.records.at(-1)?.job.state).toBe('cancelled');
    expect(frames.rows.filter((frame) => frame.mode === 'whiten')).toEqual([]);
  });

  it('a cancel during the step files nothing', async () => {
    const { submit, settle, source, jobs, frames, bus, cancelLocal } = setup();
    const parent = await source();
    bus.subscribe((event) => {
      if (event.type === 'job.updated' && event.data.state === 'running') {
        cancelLocal(event.data.id);
      }
    });

    await submit({ frameId: parent.id, kind: 'whiten' });
    await settle();

    expect(jobs.records.at(-1)?.job.state).toBe('cancelled');
    expect(frames.rows.filter((frame) => frame.mode === 'whiten')).toEqual([]);
  });

  it('a cancel while the frame is being filed claims nothing: the job ends done', async () => {
    const { submit, settle, source, jobs, bus, cancelLocal } = setup();
    const parent = await source();
    const answers: boolean[] = [];
    bus.subscribe((event) => {
      const id = jobs.records.at(-1)?.job.id;
      if (event.type === 'frame.created' && event.data.mode === 'whiten' && id !== undefined) {
        answers.push(cancelLocal(id));
      }
    });

    await submit({ frameId: parent.id, kind: 'whiten' });
    await settle();

    expect(answers).toEqual([false]);
    expect(jobs.records.at(-1)?.job.state).toBe('done');
  });

  it('a failed step ends its row and the next run goes on, even when the log fails too', async () => {
    let calls = 0;
    const real = fakeImageBytes({ width: 512, height: 512, salt: 'white' });
    const { submit, settle, source, jobs, frames } = setup({
      whiten: () => {
        calls += 1;
        return calls === 1 ? Promise.reject(new Error('a bug')) : Promise.resolve(real);
      },
      onUnexpected: () => {
        throw new Error('the database is closing');
      },
    });
    const parent = await source();

    await submit({ frameId: parent.id, kind: 'whiten' });
    const failed = jobs.records.at(-1)?.job.id;
    await submit({ frameId: parent.id, kind: 'whiten', force: true });
    await settle();

    expect(jobs.records.find((record) => record.job.id === failed)?.job).toMatchObject({
      state: 'failed',
      error: { code: 'INTERNAL' },
    });
    expect(jobs.records.at(-1)?.job.state).toBe('done');
    expect(frames.rows.filter((frame) => frame.mode === 'whiten')).toHaveLength(1);
  });

  it('a stop cancels what waits at once, has the running step file nothing, and refuses what comes later', async () => {
    const entered = Promise.withResolvers<undefined>();
    const step = Promise.withResolvers<Uint8Array>();
    const { submit, settle, source, jobs, frames, stopLocal } = setup({
      whiten: () => {
        entered.resolve(undefined);
        return step.promise;
      },
    });
    const parent = await source();
    const first = await submit({ frameId: parent.id, kind: 'whiten' });
    const second = await submit({ frameId: parent.id, kind: 'whiten', force: true });
    await entered.promise;
    const stateOf = (id: string | undefined) =>
      jobs.records.find((record) => record.job.id === id)?.job.state;

    const stopped = stopLocal();
    expect(stateOf(second.jobIds[0])).toBe('cancelled');
    expect(stateOf(first.jobIds[0])).toBe('running');
    step.resolve(fakeImageBytes({ width: 512, height: 512, salt: 'white' }));
    await stopped;
    const late = await submit({ frameId: parent.id, kind: 'whiten', force: true });
    await settle();

    expect(stateOf(first.jobIds[0])).toBe('cancelled');
    expect(stateOf(late.jobIds[0])).toBe('cancelled');
    expect(frames.rows.filter((frame) => frame.mode === 'whiten')).toEqual([]);
  });
});

describe('postprocess.run for whiten refuses what would change nothing', () => {
  it('files the ground the result reads as, so a frame carries its fact from the start', async () => {
    const { submit, settle, source, frames } = setup({
      whiten: () => Promise.resolve(fakeImageBytes({ width: 512, height: 512, ground: 'other' })),
    });
    const parent = await source();
    expect(parent.ground).toBe('white');

    await submit({ frameId: parent.id, kind: 'whiten' });
    await settle();

    expect(frames.rows.at(-1)).toMatchObject({ mode: 'whiten', ground: 'other' });
  });

  it('refuses a frame a whiten made: nothing is stored', async () => {
    const { submit, settle, source, frames, turns, jobs } = setup();
    const parent = await source();
    await submit({ frameId: parent.id, kind: 'whiten' });
    await settle();
    const child = frames.rows.at(-1);
    const stored = {
      frames: frames.rows.length,
      turns: turns.rows.length,
      jobs: jobs.records.length,
    };

    await expect(submit({ frameId: child?.id ?? parent.id, kind: 'whiten' })).rejects.toMatchObject(
      {
        code: 'CONFLICT',
        details: { reason: 'nothing-to-whiten', ground: 'white-already' },
      },
    );
    expect({
      frames: frames.rows.length,
      turns: turns.rows.length,
      jobs: jobs.records.length,
    }).toEqual(stored);
  });

  it('reads an old frame that has no fact, stores the fact and stores nothing else when its ground is not white', async () => {
    const { submit, source, frames, turns, jobs } = setup({
      groundOf: () => Promise.resolve('other'),
    });
    const parent = await source();
    const old = { ...parent };
    delete old.ground;
    frames.update(old);

    await expect(submit({ frameId: parent.id, kind: 'whiten' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'nothing-to-whiten', ground: 'not-white' },
    });

    expect(frames.findById(parent.id)?.ground).toBe('other');
    expect(turns.rows.filter((turn) => turn.kind === 'postprocess')).toEqual([]);
    expect(jobs.records.filter((record) => record.job.mode === 'whiten')).toEqual([]);
  });

  it('whitens an old frame whose ground reads white, and keeps the fact it learned', async () => {
    const { submit, settle, source, frames } = setup({ groundOf: () => Promise.resolve('white') });
    const parent = await source();
    const old = { ...parent };
    delete old.ground;
    frames.update(old);

    await submit({ frameId: parent.id, kind: 'whiten' });
    await settle();

    expect(frames.findById(parent.id)?.ground).toBe('white');
    expect(frames.rows.filter((frame) => frame.mode === 'whiten')).toHaveLength(1);
  });
});
