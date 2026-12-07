import { AppError, FrameSidecarSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { postProcessKey } from '../../frames/index.ts';
import { PROJECT, setup, THREAD } from '../../testing/postprocess-world.ts';

import type { EnginePart } from '../../memory/index.ts';
import type { Frame, GeneratedFrame } from '@onart/contracts';

const rejection = async (promise: Promise<unknown>): Promise<AppError> => {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

describe('postprocess.run and parts that are not in memory', () => {
  const part: EnginePart = {
    key: 'upscaler:0000000000000001',
    role: 'upscaler',
    class: 'UpscaleModelLoader',
  };

  it('refuses an agent’s submit for a manual type and accepts it for an «Автоматично» one', async () => {
    const manual = setup({ memory: { parts: [part] } });
    const parent = await manual.source();
    const refused = await rejection(
      manual.submit({ frameId: parent.id, kind: 'upscale-2048', ifNotLoaded: 'refuse' }),
    );
    expect(refused).toMatchObject({
      code: 'MODEL_NOT_LOADED',
      details: { hint: 'onart load --pp upscale-2048' },
    });

    const auto = setup({ memory: { parts: [part], auto: { aux: true } } });
    const source = await auto.source();
    const result = await auto.submit({
      frameId: source.id,
      kind: 'upscale-2048',
      ifNotLoaded: 'refuse',
    });
    expect(result.jobIds).toHaveLength(1);
  });

  it('names the switch of the group that is off when another group loads by itself', async () => {
    const mixed = setup({ memory: { parts: [part], auto: { diffusion: true } } });
    const parent = await mixed.source();

    const refused = await rejection(
      mixed.submit({ frameId: parent.id, kind: 'upscale-2048', ifNotLoaded: 'refuse' }),
    );

    expect(refused.details).toMatchObject({
      hint: 'onart load --pp upscale-2048, or turn on memory.autoLoad.aux',
    });
  });
});

describe('postprocess.run for upscale-2048', () => {
  it('makes a child frame: parent link, own sidecar, the source name plus _2048', async () => {
    const { submit, settle, source, engine, jobs, turns, frames, files, bus } = setup();
    const parent = await source();

    const result = await submit({ frameId: parent.id, kind: 'upscale-2048' });
    await settle();

    expect(result).toMatchObject({ cached: [], warnings: [] });
    expect(result.jobIds).toHaveLength(1);
    const turn = turns.rows.at(-1);
    expect(turn).toMatchObject({
      kind: 'postprocess',
      author: 'user',
      request: { frameId: parent.id, kind: 'upscale-2048' },
      jobIds: result.jobIds,
    });
    const record = jobs.records.at(-1);
    expect(record?.job).toMatchObject({
      state: 'done',
      mode: 'upscale-2048',
      model: 'fake-model',
      sourceFrameId: parent.id,
    });
    expect(record?.postprocess).toMatchObject({
      kind: 'upscale-2048',
      source: { ref: parent.id, sha256: parent.imageSha256, width: 512, height: 512 },
      baseName: 'red-scarf_fake_standard_s5_2048',
    });
    const child = frames.rows.at(-1);
    expect(child).toMatchObject({
      parentId: parent.id,
      mode: 'upscale-2048',
      model: 'fake-model',
      seed: 5,
      prompt: 'a yellow coin',
      width: 2048,
      height: 2048,
      status: 'active',
      threadId: THREAD.id,
      turnId: turn?.id,
      engineVersion: 'fake 1',
      key: postProcessKey({
        kind: 'upscale-2048',
        version: 1,
        engineLock: 'lock.fake',
        sourceSha256: parent.imageSha256,
      }),
    });
    expect(child?.files.image.win).toBe('E:\\out\\red-scarf_fake_standard_s5_2048.png');
    expect(child?.warnings).toEqual([]);
    expect(record?.job.frameId).toBe(child?.id);
    const sidecar = files.disk.get('E:\\out\\red-scarf_fake_standard_s5_2048.json')?.text ?? '';
    expect(FrameSidecarSchema.parse(JSON.parse(sidecar))).toMatchObject({
      parentId: parent.id,
      width: 2048,
      height: 2048,
    });
    expect(engine.calls.posts).toEqual([
      {
        jobId: result.jobIds[0],
        kind: 'upscale-2048',
        input: {
          name: `${parent.imageSha256}.png`,
          sha256: parent.imageSha256,
          source: parent.files.image.win,
        },
        source: { width: 512, height: 512 },
        target: { width: 2048, height: 2048 },
      },
    ]);
    expect(engine.calls.runs).toHaveLength(1); // only the source's own generation
    const types = bus.events.map((event) => event.type);
    expect(types.filter((type) => type === 'frame.created')).toHaveLength(2);
    expect(bus.events.filter((event) => event.type === 'turn.created')).toHaveLength(2);
  });

  it('keeps the aspect: a 512×384 frame ends at 2048×1536', async () => {
    const { submit, settle, source, frames, engine } = setup();
    // A second frame of another shape, indexed beside the generated one.
    const parent: GeneratedFrame = {
      ...(await source()),
      width: 512,
      height: 384,
      id: 'frm_wide000000',
      projectId: PROJECT.id,
      files: {
        image: { win: 'E:\\out\\red-scarf\\wide.png', wsl: '/mnt/e/out/red-scarf/wide.png' },
        sidecar: { win: 'E:\\out\\red-scarf\\wide.json', wsl: '/mnt/e/out/red-scarf/wide.json' },
      },
    };
    frames.insert(parent);

    await submit({ frameId: parent.id, kind: 'upscale-2048' });
    await settle();

    expect(engine.calls.posts[0]?.target).toEqual({ width: 2048, height: 1536 });
    expect(frames.rows.at(-1)).toMatchObject({ width: 2048, height: 1536 });
    expect(frames.rows.at(-1)?.files.image.win).toBe('E:\\out\\wide_2048.png');
  });

  it('tells the engine a transparent source is transparent, and says nothing for an opaque one', async () => {
    const { submit, settle, source, frames, engine } = setup();
    const opaque = await source();
    const clear: GeneratedFrame = {
      ...opaque,
      id: 'frm_clear000000',
      imageSha256: 'c'.repeat(64), // another picture, so the cache of the opaque one's child does not answer
      transparent: true,
      files: {
        image: { win: 'E:\\out\\red-scarf\\clear.png', wsl: '/mnt/e/out/red-scarf/clear.png' },
        sidecar: { win: 'E:\\out\\red-scarf\\clear.json', wsl: '/mnt/e/out/red-scarf/clear.json' },
      },
    };
    frames.insert(clear);

    await submit({ frameId: clear.id, kind: 'upscale-2048' });
    await settle();
    await submit({ frameId: opaque.id, kind: 'upscale-2048' });
    await settle();

    expect(engine.calls.posts[0]).toMatchObject({ transparent: true });
    expect(engine.calls.posts[1]).not.toHaveProperty('transparent');
  });

  it('answers a repeat from the cache; force makes a new child named _v2', async () => {
    const { submit, settle, source, frames, engine, jobs } = setup();
    const parent = await source();
    await submit({ frameId: parent.id, kind: 'upscale-2048' });
    await settle();
    const first = frames.rows.at(-1);

    const again = await submit({ frameId: parent.id, kind: 'upscale-2048', author: 'agent:codex' });
    await settle();

    expect(again.cached).toEqual([{ jobId: again.jobIds[0], frameId: first?.id }]);
    expect(jobs.records.at(-1)?.job).toMatchObject({ state: 'cached', frameId: first?.id });
    expect(engine.calls.posts).toHaveLength(1);

    await submit({ frameId: parent.id, kind: 'upscale-2048', force: true });
    await settle();
    expect(engine.calls.posts).toHaveLength(2);
    expect(frames.rows.at(-1)?.files.image.win).toBe(
      'E:\\out\\red-scarf_fake_standard_s5_2048_v2.png',
    );
    expect(frames.rows.at(-1)?.id).not.toBe(first?.id);
  });

  it('refuses without storing anything: unknown frame, trashed frame, frame already 2048', async () => {
    const { submit, source, frames, turns, jobs } = setup();
    const parent = await source();
    const turnsBefore = turns.rows.length;
    const jobsBefore = jobs.records.length;

    const missing = await rejection(submit({ frameId: 'frm_zzzzzzzzzz', kind: 'upscale-2048' }));
    expect(missing.code).toBe('NOT_FOUND');

    const trashed: Frame = {
      ...parent,
      id: 'frm_trashed000',
      status: 'trashed',
      files: {
        image: { win: 'E:\\out\\red-scarf\\t.png', wsl: '/mnt/e/out/red-scarf/t.png' },
        sidecar: { win: 'E:\\out\\red-scarf\\t.json', wsl: '/mnt/e/out/red-scarf/t.json' },
      },
    };
    frames.insert(trashed);
    const trashRefusal = await rejection(submit({ frameId: trashed.id, kind: 'upscale-2048' }));
    expect(trashRefusal.code).toBe('INVALID_INPUT');
    expect(trashRefusal.message).toContain('in the trash');

    // a frame deleted for good is not "in the trash": there is nothing to restore
    const purged: Frame = {
      ...trashed,
      id: 'frm_purged0000',
      status: 'purged',
      files: {
        image: { win: 'E:\\out\\red-scarf\\p.png', wsl: '/mnt/e/out/red-scarf/p.png' },
        sidecar: { win: 'E:\\out\\red-scarf\\p.json', wsl: '/mnt/e/out/red-scarf/p.json' },
      },
    };
    frames.insert(purged);
    const purgedRefusal = await rejection(submit({ frameId: purged.id, kind: 'upscale-2048' }));
    expect(purgedRefusal.code).toBe('INVALID_INPUT');
    expect(purgedRefusal.message).toContain('deleted for good');
    expect(purgedRefusal.message).not.toContain('trash');

    const large: Frame = {
      ...parent,
      id: 'frm_large00000',
      width: 2048,
      height: 2048,
      files: {
        image: { win: 'E:\\out\\red-scarf\\l.png', wsl: '/mnt/e/out/red-scarf/l.png' },
        sidecar: { win: 'E:\\out\\red-scarf\\l.json', wsl: '/mnt/e/out/red-scarf/l.json' },
      },
    };
    frames.insert(large);
    const refused = await rejection(submit({ frameId: large.id, kind: 'upscale-2048' }));
    expect(refused.code).toBe('INVALID_INPUT');
    expect(refused.message).toContain('2048');

    expect(turns.rows).toHaveLength(turnsBefore);
    expect(jobs.records).toHaveLength(jobsBefore);
  });

  it('upscales a frame whose model left the registry on the first model’s engine', async () => {
    const { submit, settle, source, frames, jobs } = setup();
    const parent = await source();
    const gone: GeneratedFrame = {
      ...parent,
      id: 'frm_foreign000',
      model: 'gone-model',
      files: {
        image: { win: 'E:\\out\\red-scarf\\f.png', wsl: '/mnt/e/out/red-scarf/f.png' },
        sidecar: { win: 'E:\\out\\red-scarf\\f.json', wsl: '/mnt/e/out/red-scarf/f.json' },
      },
    };
    frames.insert(gone);

    await submit({ frameId: gone.id, kind: 'upscale-2048' });
    await settle();

    expect(jobs.records.at(-1)?.job).toMatchObject({ state: 'done', model: 'gone-model' });
  });

  it('fails the job with the engine message and makes no frame; the source is untouched', async () => {
    const scripted: { failure?: Error } = {};
    const { submit, settle, source, frames, jobs } = setup({ fail: () => scripted.failure });
    const parent = await source();
    scripted.failure = new AppError('ENGINE_FAILED', 'UpscaleModelLoader (node 3): model missing', {
      details: { kind: 'other' },
    });

    await submit({ frameId: parent.id, kind: 'upscale-2048' });
    await settle();

    expect(jobs.records.at(-1)?.job).toMatchObject({
      state: 'failed',
      error: { code: 'ENGINE_FAILED', message: 'UpscaleModelLoader (node 3): model missing' },
    });
    expect(frames.rows).toHaveLength(1);
  });

  it('can be cancelled while it runs: no frame, the job is cancelled', async () => {
    let release: () => void = () => undefined;
    let hold = false;
    const { submit, source, frames, jobs, scheduler, settle } = setup({
      hold: () =>
        hold
          ? new Promise<void>((resolve) => {
              release = resolve;
            })
          : undefined,
    });
    const parent = await source();
    hold = true;

    const result = await submit({ frameId: parent.id, kind: 'upscale-2048' });
    while (scheduler.status().running === null) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const [jobId] = result.jobIds;
    if (jobId === undefined) {
      throw new Error('no job');
    }
    scheduler.cancel(jobId);
    await settle();
    release();

    expect(jobs.records.at(-1)?.job.state).toBe('cancelled');
    expect(frames.rows).toHaveLength(1);
  });
});

describe('postprocess.run makes a version of the source’s card', () => {
  it('files the child in the card as its main, and an agent’s child waits in the history of the user’s card', async () => {
    const { submit, settle, source, frames, jobs } = setup();
    const parent = await source();

    const lead = await submit({ frameId: parent.id, kind: 'upscale-2048' });
    await settle();
    const agent = await submit({ frameId: parent.id, kind: 'cutout', author: 'agent:fern' });
    await settle();

    const [leadJob, agentJob] = [lead, agent].map((made) =>
      jobs.findById(made.jobIds[0] ?? 'job_0'),
    );
    expect(leadJob?.cardId).toBe(parent.id);
    expect(agentJob?.cardId).toBe(parent.id);
    const [child, waiting] = frames.rows.slice(1).map((row) => frames.findById(row.id));
    expect(child).toMatchObject({ cardId: parent.id, parentId: parent.id });
    expect(child).not.toHaveProperty('main');
    expect(waiting).toMatchObject({ cardId: parent.id, main: false, versionCount: 3 });
    expect(frames.findById(parent.id)).toMatchObject({ main: false });
  });

  it('shows the cached child again when the user asks for it a second time, not when an agent does', async () => {
    const { submit, source, frames, bus, settle } = setup();
    const parent = await source();
    await submit({ frameId: parent.id, kind: 'upscale-2048' });
    await settle();
    const child = frames.rows.at(-1);
    frames.setMain(parent.id);

    await submit({ frameId: parent.id, kind: 'upscale-2048', author: 'agent:fern' });
    expect(frames.findById(child?.id ?? parent.id)).toMatchObject({ main: false });

    const again = await submit({ frameId: parent.id, kind: 'upscale-2048' });

    expect(again.cached).toEqual([{ jobId: again.jobIds[0], frameId: child?.id }]);
    expect(frames.findById(child?.id ?? parent.id)).not.toHaveProperty('main');
    expect(frames.findById(parent.id)).toMatchObject({ main: false });
    expect(bus.events.filter((event) => event.type === 'frame.mainChanged')).toHaveLength(1);
  });
});

describe('postprocess.run while an install has the engine out of use', () => {
  it('refuses an engine procedure at once and stores nothing, and still takes a pixel step', async () => {
    const { submit, source, settle, suspendEngine, jobs, turns } = setup();
    const parent = await source();
    suspendEngine('the engine is being installed');
    const stored = { jobs: jobs.records.length, turns: turns.rows.length };

    const refused = await rejection(submit({ frameId: parent.id, kind: 'upscale-2048' }));

    expect(refused).toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      message: 'the engine is being installed',
      details: { reason: 'engine-installing', hint: expect.stringContaining('wait') as string },
    });
    expect({ jobs: jobs.records.length, turns: turns.rows.length }).toEqual(stored);
    expect((await submit({ frameId: parent.id, kind: 'whiten' })).jobIds).toHaveLength(1); // no engine needed
    await settle();
  });
});

describe('postprocess.run when the procedure’s model file is not on disk', () => {
  const GONE = [{ role: 'upscale-2048', name: '4x_foolhardy_Remacri.pth' }];

  it('refuses an engine procedure with the model-files reason before anything is stored, and takes a pixel step', async () => {
    const asked: string[] = [];
    const { submit, source, settle, jobs, turns } = setup({
      missingFiles: (model) => {
        asked.push(model);
        return Promise.resolve(GONE);
      },
    });
    const parent = await source();
    const stored = { jobs: jobs.records.length, turns: turns.rows.length };

    const refused = await rejection(submit({ frameId: parent.id, kind: 'upscale-2048' }));

    expect(refused).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'model-files', model: 'upscale-2048', files: GONE },
    });
    expect({ jobs: jobs.records.length, turns: turns.rows.length }).toEqual(stored);
    expect(asked).toEqual(['upscale-2048']);
    expect((await submit({ frameId: parent.id, kind: 'whiten' })).jobIds).toHaveLength(1); // no file for a pixel step
    expect(asked).toEqual(['upscale-2048']);
    await settle();
  });

  it('takes the request when the file is there, and does not look for it again for a cached answer', async () => {
    const asked: string[] = [];
    const { submit, source, settle } = setup({
      missingFiles: (model) => {
        asked.push(model);
        return Promise.resolve([]);
      },
    });
    const parent = await source();

    await submit({ frameId: parent.id, kind: 'upscale-2048' });
    await settle();
    const again = await submit({ frameId: parent.id, kind: 'upscale-2048' });

    expect(again.cached).toHaveLength(1);
    expect(asked).toEqual(['upscale-2048']);
  });

  it('refuses for the engine first when both are missing', async () => {
    const { submit, source, suspendEngine } = setup({
      missingFiles: () => Promise.resolve(GONE),
    });
    const parent = await source();
    suspendEngine('the engine is being installed');

    await expect(submit({ frameId: parent.id, kind: 'upscale-2048' })).rejects.toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
    });
  });
});
