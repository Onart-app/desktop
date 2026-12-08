import { FrameSidecarSchema, StudioEventSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { PROJECT, REQUEST, setupGeneration as setup } from '../../testing/generation-world.ts';

import type { EnginePart } from '../../memory/index.ts';
import type { GenerationRequest } from '@onart/contracts';

describe('generate.submit and the run of its jobs', () => {
  it('refuses a submit into a project whose folder is gone, asked of the disk now, and stores nothing', async () => {
    const asked: string[] = [];
    let gone = true;
    const { submit, jobs, turns, bus } = setup({
      folderGone: (project) => {
        asked.push(project.id);
        return Promise.resolve(gone);
      },
    });

    await expect(submit(REQUEST)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'folder-missing', projectId: PROJECT.id },
    });
    expect(turns.rows).toEqual([]);
    expect(jobs.records).toEqual([]);
    expect(bus.events).toEqual([]);

    // the folder is back: the next submit asks again, and goes
    gone = false;
    await expect(submit(REQUEST)).resolves.toHaveProperty('turnId');
    expect(asked).toEqual([PROJECT.id, PROJECT.id]);
  });

  it('tells the files the engine reads itself while the jobs run, once, and nothing when it reads none', async () => {
    const { submit } = setup({ ownFiles: ['diff.pth'] });
    expect((await submit(REQUEST)).ownReads).toEqual(['diff.pth']);
    expect(await setup({}).submit(REQUEST)).not.toHaveProperty('ownReads');
  });

  it('stores and queues nothing when naming those files throws', async () => {
    const { submit, jobs, turns } = setup({
      ownFiles: () => {
        throw new Error('no graph');
      },
    });
    await expect(submit(REQUEST)).rejects.toThrow('no graph');
    expect(turns.rows).toEqual([]);
    expect(jobs.records).toEqual([]);
  });

  it('refuses a submit whose model is not in memory when asked to, and waits for it otherwise', async () => {
    const part: EnginePart = {
      key: 'fake:0000000000000001',
      role: 'diffusion',
      class: 'UNETLoader',
    };
    const { submit, jobs, turns, bus, memory, executor, settle } = setup({
      parts: [part],
      absent: [part.key],
    });

    await expect(submit({ ...REQUEST, ifNotLoaded: 'refuse' })).rejects.toMatchObject({
      code: 'MODEL_NOT_LOADED',
      details: { model: 'fake-model', missing: [expect.objectContaining({ key: part.key })] },
    });
    expect(turns.rows).toEqual([]);
    expect(jobs.records).toEqual([]);
    expect(bus.events).toEqual([]);

    const waited = await submit({ ...REQUEST, ifNotLoaded: 'wait' });
    expect(waited.jobIds.map((id) => jobs.findById(id)?.state)).toEqual([
      'waiting_model',
      'waiting_model',
    ]);
    expect(waited.waitingFor).toMatchObject({ keys: [part.key], offer: 'vram' });

    // a part whose load is on its way is not refused: the job runs after the Load
    memory.holdNext();
    const loadingNow = executor.act(async (signal) => {
      await memory.load(
        [part.key],
        'vram',
        { kind: 'user', at: '2026-10-16T12:00:00.000Z' },
        signal,
      );
      return { answer: undefined, settled: Promise.resolve() };
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(memory.loading().has(part.key)).toBe(true);
    const accepted = await submit({ ...REQUEST, ifNotLoaded: 'refuse' });
    // …and it reads «модель завантажується» (waiting_model, loading), not «у черзі»
    expect(accepted.jobIds.map((jobId) => jobs.findById(jobId)?.state)).toEqual([
      'waiting_model',
      'waiting_model',
    ]);
    expect(jobs.findById(accepted.jobIds[0] ?? 'job_0000000000')?.waitingFor).toMatchObject({
      kind: 'model',
      loading: true,
    });
    memory.finish();
    await loadingNow;
    await new Promise((resolve) => setTimeout(resolve, 0));
    await settle();
    expect(accepted.jobIds.map((jobId) => jobs.findById(jobId)?.state)).toEqual(['done', 'done']);
  });

  it('does not refuse a part of an «Автоматично» type for an agent (F5): the queue loads it; a manual type still refuses', async () => {
    const part: EnginePart = {
      key: 'fake:0000000000000001',
      role: 'diffusion',
      class: 'UNETLoader',
    };
    const manual = setup({ parts: [part], absent: [part.key] });
    await expect(manual.submit({ ...REQUEST, ifNotLoaded: 'refuse' })).rejects.toMatchObject({
      code: 'MODEL_NOT_LOADED',
    });

    const auto = setup({ parts: [part], absent: [part.key], auto: { diffusion: true } });
    const accepted = await auto.submit({ ...REQUEST, ifNotLoaded: 'refuse' });
    expect(accepted.jobIds).toHaveLength(2);

    // another type's switch does not cover it
    const other = setup({ parts: [part], absent: [part.key], auto: { aux: true, llm: true } });
    await expect(other.submit({ ...REQUEST, ifNotLoaded: 'refuse' })).rejects.toMatchObject({
      code: 'MODEL_NOT_LOADED',
    });
  });

  it('turns a request into a turn, one job per seed, and frames with human names', async () => {
    const { submit, settle, jobs, turns, frames, files, bus, engine } = setup();

    const result = await submit(REQUEST);
    await settle();

    expect(result).toMatchObject({
      jobIds: expect.any(Array) as unknown,
      cached: [],
      warnings: [],
    });
    expect(turns.rows).toHaveLength(1);
    expect(turns.rows[0]).toMatchObject({
      kind: 'generate',
      author: 'user',
      jobIds: result.jobIds,
    });
    expect(jobs.records.map((record) => record.job.state)).toEqual(['done', 'done']);
    expect(frames.rows.map((frame) => frame.files.image.win)).toEqual([
      'E:\\out\\red-scarf_fake_standard_s5.png',
      'E:\\out\\red-scarf_fake_standard_s6.png',
    ]);
    expect(frames.rows.map((frame) => frame.jobId)).toEqual(result.jobIds);
    expect(jobs.records.map((record) => record.job.frameId)).toEqual(
      frames.rows.map((frame) => frame.id),
    );
    expect(engine.calls.runs).toHaveLength(2);
    const sidecar = files.disk.get('E:\\out\\red-scarf_fake_standard_s5.json')?.text ?? '';
    expect(FrameSidecarSchema.parse(JSON.parse(sidecar))).toMatchObject({
      model: 'fake-model',
      adapterVersion: '2.0.0+lock.fake',
      engineVersion: 'fake 1',
      seed: 5,
      width: 512,
      height: 512,
      author: 'user',
      timings: { queueMs: 0, runMs: 5 },
    });
    expect(files.disk.has(`E:\\engine\\output\\${String(result.jobIds[0])}_00001_.png`)).toBe(
      false,
    );
    const types = bus.events.map((event) => StudioEventSchema.parse(event).type);
    expect(types[0]).toBe('turn.created');
    expect(types.filter((type) => type === 'frame.created')).toHaveLength(2);
    expect(bus.events.filter((event) => event.type === 'job.updated').at(-1)).toMatchObject({
      data: { state: 'done' },
    });
  });

  it('walks a job through queued, starting and running with progress, then done', async () => {
    const { submit, settle, bus } = setup();

    await submit({ ...REQUEST, seeds: [5] });
    await settle();

    const states = bus.events.flatMap((event) =>
      event.type === 'job.updated' ? [event.data.state] : [],
    );
    expect(states).toEqual(['queued', 'starting', 'running', 'running', 'done']);
    const progress = bus.events.find(
      (event) => event.type === 'job.updated' && event.data.progress !== undefined,
    );
    expect(progress).toMatchObject({ data: { progress: { phase: 'running', step: 1, steps: 1 } } });
  });

  it('answers a repeat from the cache, and force makes new frames with _v2 names', async () => {
    const { submit, settle, jobs, frames, engine } = setup();
    await submit(REQUEST);
    await settle();

    const again = await submit(REQUEST);
    await settle();

    expect(again.cached).toEqual(
      frames.rows.map((frame, index) => ({ jobId: again.jobIds[index], frameId: frame.id })),
    );
    expect(engine.calls.runs).toHaveLength(2);
    expect(jobs.records.slice(2).map((record) => record.job.state)).toEqual(['cached', 'cached']);

    await submit({ ...REQUEST, force: true });
    await settle();

    expect(engine.calls.runs).toHaveLength(4);
    expect(frames.rows.map((frame) => frame.files.image.win.split('\\').at(-1))).toEqual([
      'red-scarf_fake_standard_s5.png',
      'red-scarf_fake_standard_s6.png',
      'red-scarf_fake_standard_s5_v2.png',
      'red-scarf_fake_standard_s6_v2.png',
    ]);
  });

  it('draws random seeds that no active frame with the same parameters has', async () => {
    const { submit, settle, jobs } = setup({ seeds: [5, 6, 7] });
    await submit({ ...REQUEST, seeds: [5] });
    await settle();

    await submit({ ...REQUEST, seeds: { count: 2 } });
    await settle();

    expect(jobs.records.map((record) => record.job.seed)).toEqual([5, 6, 7]);
    expect(jobs.records.map((record) => record.job.state)).toEqual(['done', 'done', 'done']);
  });

  it('returns the warnings of the resolution and keeps them in the sidecar', async () => {
    const { submit, settle, frames } = setup();

    const result = await submit({ ...REQUEST, seeds: [5], negative: 'blurry' });
    await settle();

    expect(result.warnings).toEqual([expect.stringContaining('cfg was raised from 1 to 2')]);
    expect(frames.rows[0]).toMatchObject({ cfg: 2, warnings: result.warnings });
  });

  it('records the real PNG size and warns when it differs from the resolved one', async () => {
    const { submit, settle, frames } = setup({ drift: 8 });

    await submit({ ...REQUEST, seeds: [5] });
    await settle();

    expect(frames.rows[0]).toMatchObject({ width: 520, height: 512 });
    expect(frames.rows[0]?.warnings).toEqual([expect.stringContaining('wrote 520×512')]);
  });

  it('names the asset a picture of another project became, in the turn and in every job', async () => {
    const local = 'ast_0000000042';
    const named = 'ast_0000000099';
    const { submit, assets, turns, jobs } = setup({
      followRefs: (_project, refs) => Promise.resolve(refs.map(() => local)),
    });
    for (const id of [local, named] as const) {
      assets.insert({
        id,
        projectId: PROJECT.id,
        sha256: id === local ? 'a'.repeat(64) : 'b'.repeat(64),
        name: 'coat.png',
        format: 'png',
        width: 640,
        height: 480,
        path: { win: `E:\\out\\_refs\\${id}.png`, wsl: `/mnt/e/out/_refs/${id}.png` },
        createdAt: '2026-10-16T11:00:00.000Z',
      });
    }

    await submit({ ...REQUEST, mode: 'edit', refs: [named] });

    expect(turns.rows[0]).toMatchObject({ request: { refs: [local] } });
    expect(jobs.records.map((record) => record.resolved.refs.map((ref) => ref.ref))).toEqual([
      [local],
      [local],
    ]);
  });

  it('imports nothing for a submit it refuses', async () => {
    let followed = 0;
    const { submit } = setup({
      followRefs: (_project, refs) => {
        followed += 1;
        return Promise.resolve([...refs]);
      },
    });

    await expect(
      submit({ ...REQUEST, mode: 'edit', refs: ['ast_0000000099'] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    expect(followed).toBe(0);
  });

  describe('refusals store nothing', () => {
    it.each([
      ['an unknown project', { projectId: 'prj_bbbbbbbbbb' }, 'NOT_FOUND'],
      ['an unknown thread', { threadId: 'thr_bbbbbbbbbb' }, 'NOT_FOUND'],
      ['an unknown model', { model: 'nope' }, 'NOT_FOUND'],
      ['a mode the manifest lacks', { mode: 'inpaint' }, 'UNSUPPORTED_BY_MODEL'],
      ['an edit without refs', { mode: 'edit' }, 'UNSUPPORTED_BY_MODEL'],
      ['a ref that is not in the project', { mode: 'edit', refs: ['ast_zzzzzzzzzz'] }, 'NOT_FOUND'],
      ['LoRAs on a model that takes none', { loras: [{ name: 'x' }] }, 'UNSUPPORTED_BY_MODEL'],
    ] as const)('%s', async (_name, change, code) => {
      const { submit, turns, jobs, bus } = setup();

      await expect(submit({ ...REQUEST, ...change } as GenerationRequest)).rejects.toMatchObject({
        code,
      });
      expect(turns.rows).toEqual([]);
      expect(jobs.records).toEqual([]);
      expect(bus.events).toEqual([]);
    });
  });

  it('refuses an unknown model naming the command that lists the models, with no count of its own', async () => {
    const { submit } = setup();

    await expect(submit({ ...REQUEST, model: 'nope' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'No model "nope": `onart models` lists the models a request can name',
    });
  });

  it('refuses a thread that belongs to another project, with INVALID_INPUT', async () => {
    const { submit, projects, turns } = setup();
    projects.insert({ ...PROJECT, id: 'prj_bbbbbbbbbb', slug: 'other' });

    await expect(submit({ ...REQUEST, projectId: 'prj_bbbbbbbbbb' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(turns.rows).toEqual([]);
  });

  it('refuses layout boxes for a mode that takes none, naming the model, and stores nothing', async () => {
    const { submit, jobs, turns } = setup();
    const boxes = [{ x: 0, y: 0, w: 0.5, h: 0.5, kind: 'object' as const, words: 'a lamp' }];

    await expect(submit({ ...REQUEST, boxes })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: expect.stringContaining('Fake model') as unknown,
    });
    expect(turns.rows).toEqual([]);
    expect(jobs.records).toEqual([]);
  });

  it('cancels the running job and the waiting ones when the scheduler stops', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { submit, executor, jobs, engine } = setup({ hold: () => gate });

    await submit(REQUEST);
    while (engine.calls.runs.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(jobs.records.map((record) => record.job.state)).toEqual(['running', 'queued']);
    expect(executor.status()).toMatchObject({ running: jobs.records[0]?.job.id, queued: 1 });

    await executor.stop();
    release();

    expect(jobs.records.map((record) => record.job.state)).toEqual(['cancelled', 'cancelled']);
    expect(executor.status()).toMatchObject({ running: null, queued: 0 });
  });

  it('ends a job cancelled while the engine starts at once, and lets the start finish for the next job', async () => {
    let finish: () => void = () => undefined;
    const starting = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { submit, executor, jobs, engine, settle } = setup({ start: () => starting });

    const {
      jobIds: [jobId],
    } = await submit({ ...REQUEST, seeds: [5] });
    if (jobId === undefined) {
      throw new Error('no job');
    }
    while (engine.calls.ensureRunning === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(jobs.findById(jobId)?.state).toBe('starting');

    expect(executor.cancel(jobId)).toBe(true);
    await settle(); // the start is still held: only the cancel can free the lane

    expect(jobs.findById(jobId)?.state).toBe('cancelled');
    expect(engine.calls.runs).toEqual([]);
    finish();
  });
  it('interrupts the engine on a pause and puts the job back with its seed and no frame; resume makes the frame', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { submit, executor, jobs, engine, frames, settle } = setup({ hold: () => gate });

    const {
      jobIds: [jobId],
    } = await submit({ ...REQUEST, seeds: [5] });
    if (jobId === undefined) {
      throw new Error('no job');
    }
    while (engine.calls.runs.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    executor.pause();
    while (executor.status().running !== null) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    expect(jobs.findById(jobId)).toMatchObject({ state: 'queued', attempts: 0 });
    expect(jobs.findById(jobId)?.error).toBeUndefined();
    expect(frames.rows).toEqual([]);

    release();
    executor.resume();
    await settle();
    expect(jobs.findById(jobId)).toMatchObject({ state: 'done', attempts: 1 });
    expect(engine.calls.runs).toHaveLength(2);
    expect(frames.rows).toHaveLength(1);
  });
});
