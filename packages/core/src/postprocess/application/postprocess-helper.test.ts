import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { postProcessKey } from '../../frames/index.ts';
import { must } from '../../testing/index.ts';
import { PROJECT, setup, THREAD } from '../../testing/postprocess-world.ts';

import type { ChooseHelper, HelperChoice } from './ports.ts';
import type { PostProcessOptions } from '../../testing/postprocess-world.ts';
import type { ImportedFrame } from '@onart/contracts';

const HASH = 'e'.repeat(64);

/** Remacri as the catalog hands it over: the kind's default. */
const REMACRI: HelperChoice = {
  byDefault: true,
  helper: {
    file: '4x_foolhardy_Remacri.pth',
    runner: 'upscale',
    name: 'Remacri',
    sha256: HASH,
  },
};

/** Another upscaler of the catalog: not the default. */
const REAL_ESRGAN: HelperChoice = {
  byDefault: false,
  helper: {
    file: 'RealESRGAN_x4plus.pth',
    runner: 'upscale',
    name: 'Real-ESRGAN x4plus',
    sha256: 'f'.repeat(64),
  },
};

/** A stock BiRefNet, the cut-out that is not the default. */
const BIREFNET: HelperChoice = {
  byDefault: false,
  helper: {
    file: 'birefnet.safetensors',
    runner: 'birefnet',
    name: 'BiRefNet',
    sha256: '1'.repeat(64),
  },
};

const rejection = async (promise: Promise<unknown>): Promise<AppError> => {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

/** A world whose catalog hands out `choice` for every kind (read at each press, so a test can change it after a submit). */
const worldWith = (choice: () => HelperChoice | undefined, options: PostProcessOptions = {}) => {
  const asked: { kind: string; row: string | undefined }[] = [];
  const chooseHelper: ChooseHelper = (kind, row) => {
    asked.push({ kind, row });
    return Promise.resolve(choice());
  };
  return { ...setup({ chooseHelper, ...options }), asked };
};

/** What today's `upscale-2048` press of a source has always been keyed as. */
const todaysKey = (sourceSha256: string): string =>
  postProcessKey({ kind: 'upscale-2048', version: 1, engineLock: 'lock.fake', sourceSha256 });

describe('postprocess.run over the helper model', () => {
  it('names the default helper on the job and keeps today’s key, so the child of an earlier press answers', async () => {
    const world = worldWith(() => REMACRI);
    const parent = await world.source();

    await world.submit({ frameId: parent.id, kind: 'upscale-2048' });
    await world.settle();

    const child = must(world.frames.rows.at(-1));
    expect(child.key).toBe(todaysKey(parent.imageSha256));
    expect(must(world.jobs.records.at(-1)).job.helper).toBe('Remacri');
    expect(world.engine.calls.posts[0]?.helper).toEqual(REMACRI.helper);
    expect(child).toMatchObject({ helper: { name: 'Remacri', sha256: HASH } });

    const again = await world.submit({ frameId: parent.id, kind: 'upscale-2048' });
    expect(again.cached).toHaveLength(1);
    expect(world.engine.calls.posts).toHaveLength(1);
  });

  it('keys a model of several files by the hash of each file beside the primary and by no degrid, whatever the setting, and records them in the sidecar', async () => {
    const SEEDVR2: HelperChoice = {
      byDefault: false,
      helper: {
        file: 'seedvr2_3b_int8_convrot.safetensors',
        runner: 'seedvr2',
        name: 'SeedVR2 3B',
        sha256: '2'.repeat(64),
        companions: { vae: { file: 'seedvr2_ema_vae_fp16.safetensors', sha256: '3'.repeat(64) } },
      },
    };
    const keyed = async (degrid: 'on' | 'off') => {
      const world = worldWith(() => SEEDVR2, { degrid: () => degrid });
      const parent = await world.source();
      await world.submit({ frameId: parent.id, kind: 'upscale-2048' });
      await world.settle();
      return { child: must(world.frames.rows.at(-1)), parent };
    };
    const off = await keyed('off');
    expect(off.child.key).toBe(
      postProcessKey({
        kind: 'upscale-2048',
        version: 1,
        engineLock: 'lock.fake',
        sourceSha256: off.parent.imageSha256,
        helper: '2'.repeat(64),
        helperFiles: { vae: '3'.repeat(64) },
      }),
    );
    expect(off.child).toMatchObject({ helper: { files: { vae: '3'.repeat(64) } } });
    expect((await keyed('on')).child.key).toBe(off.child.key);
  });

  it('answers ×4 of a 512 frame from the 2048 child: the same picture, the same key', async () => {
    const world = worldWith(() => REMACRI);
    const parent = await world.source();
    await world.submit({ frameId: parent.id, kind: 'upscale-2048' });
    await world.settle();

    const scaled = await world.submit({
      frameId: parent.id,
      kind: 'upscale',
      upscale: { scale: 4 },
    });
    const longSide = await world.submit({
      frameId: parent.id,
      kind: 'upscale',
      upscale: { longSide: 2048 },
    });

    expect(scaled.cached).toHaveLength(1);
    expect(longSide.cached).toHaveLength(1);
    expect(world.engine.calls.posts).toHaveLength(1);
  });

  it('makes a child of its own for a size other than 2048, named by its size and keyed by its target', async () => {
    const world = worldWith(() => REMACRI);
    const parent = await world.source();

    await world.submit({ frameId: parent.id, kind: 'upscale', upscale: { scale: 2 } });
    await world.settle();

    const child = must(world.frames.rows.at(-1));
    expect(child).toMatchObject({ mode: 'upscale', width: 1024, height: 1024 });
    expect(child.files.image.win).toBe('E:\\out\\red-scarf_fake_standard_s5_x2.png');
    expect(child.key).toBe(
      postProcessKey({
        kind: 'upscale-2048',
        version: 1,
        engineLock: 'lock.fake',
        sourceSha256: parent.imageSha256,
        target: { width: 1024, height: 1024 },
      }),
    );
    expect(child.key).not.toBe(todaysKey(parent.imageSha256));
  });

  it('runs a picked model as a child of its own and hands the engine the pick', async () => {
    const world = worldWith(() => REAL_ESRGAN);
    const parent = await world.source();

    await world.submit({ frameId: parent.id, kind: 'upscale-2048' });
    await world.settle();

    const child = must(world.frames.rows.at(-1));
    expect(child.key).toBe(
      postProcessKey({
        kind: 'upscale-2048',
        version: 1,
        engineLock: 'lock.fake',
        sourceSha256: parent.imageSha256,
        helper: REAL_ESRGAN.helper.sha256,
      }),
    );
    expect(child.key).not.toBe(todaysKey(parent.imageSha256));
    expect(world.engine.calls.posts[0]?.helper).toEqual(REAL_ESRGAN.helper);
    expect(must(world.jobs.records.at(-1)).job.helper).toBe('Real-ESRGAN x4plus');
  });

  it('keeps the pick a job was queued with when the pick changes before it runs', async () => {
    let choice = REAL_ESRGAN;
    const world = worldWith(() => choice);
    const parent = await world.source();

    await world.submit({ frameId: parent.id, kind: 'upscale-2048' });
    choice = REMACRI;
    await world.settle();

    expect(world.engine.calls.posts[0]?.helper).toEqual(REAL_ESRGAN.helper);
    expect(must(world.jobs.records.at(-1)).postprocess?.helper).toEqual(REAL_ESRGAN.helper);
  });

  it('asks the catalog for the row a call names, for the kind the procedure runs', async () => {
    const world = worldWith(() => BIREFNET);
    const parent = await world.source();

    await world.submit({
      frameId: parent.id,
      kind: 'cutout',
      helper: 'cutout:birefnet.safetensors',
    });

    expect(world.asked).toEqual([{ kind: 'cutout', row: 'cutout:birefnet.safetensors' }]);
    await world.settle();
    expect(world.engine.calls.posts[0]?.helper).toEqual(BIREFNET.helper);
    expect(must(world.frames.rows.at(-1)).key).toBe(
      postProcessKey({
        kind: 'cutout',
        version: 1,
        engineLock: 'lock.fake',
        sourceSha256: parent.imageSha256,
        helper: BIREFNET.helper.sha256,
      }),
    );
  });
});

describe('postprocess.run as a restore', () => {
  const CLEANER: HelperChoice = {
    byDefault: false,
    helper: { file: '1x_DeJPG.pth', runner: 'upscale', name: 'DeJPG', sha256: '2'.repeat(64) },
  };

  it('runs the restorer on the frame as one job: a child of the same size whose key names the restorer', async () => {
    const world = worldWith(() => CLEANER);
    const parent = await world.source();

    await world.submit({ frameId: parent.id, kind: 'restore' });
    await world.settle();

    expect(world.asked).toEqual([{ kind: 'restorer', row: undefined }]);
    expect(world.engine.calls.posts).toHaveLength(1);
    expect(world.engine.calls.posts[0]).toMatchObject({ kind: 'restore', helper: CLEANER.helper });
    const child = must(world.frames.rows.at(-1));
    expect(child).toMatchObject({ mode: 'restore', width: parent.width, height: parent.height });
    expect(child.key).toBe(
      postProcessKey({
        kind: 'restore',
        version: 1,
        engineLock: 'lock.fake',
        sourceSha256: parent.imageSha256,
        helper: CLEANER.helper.sha256,
      }),
    );
  });

  it('refuses a row of another kind, a size and a degrid', async () => {
    const world = worldWith(() => CLEANER);
    const parent = await world.source();
    const refused = (extra: object) =>
      rejection(world.submit({ frameId: parent.id, kind: 'restore', ...extra }));

    expect((await refused({ helper: 'upscaler:4x_Good.pth' })).code).toBe('INVALID_INPUT');
    expect((await refused({ upscale: { scale: 2 } })).code).toBe('INVALID_INPUT');
    expect((await refused({ degrid: 'on' })).code).toBe('INVALID_INPUT');
    expect(world.engine.calls.posts).toHaveLength(0);
  });
});

describe('postprocess.run and the degrid', () => {
  const imported = (): ImportedFrame => ({
    origin: 'imported',
    id: 'frm_dddddddddd',
    key: 'd'.repeat(64),
    imageSha256: 'd'.repeat(64),
    projectId: PROJECT.id,
    threadId: THREAD.id,
    turnId: 'trn_dddddddddd',
    author: 'user',
    mode: 'import',
    width: 512,
    height: 384,
    transparent: false,
    parentId: null,
    warnings: [],
    createdAt: '2026-10-16T11:30:00.000Z',
    files: {
      image: { win: 'E:\\out\\Photo 1.png', wsl: '/mnt/e/out/Photo 1.png' },
      sidecar: { win: 'E:\\out\\Photo 1.json', wsl: '/mnt/e/out/Photo 1.json' },
    },
    status: 'active',
  });
  const withImported = (options: PostProcessOptions = {}) => {
    const world = setup({ chooseHelper: () => Promise.resolve(REMACRI), ...options });
    const frame = imported();
    world.frames.insert(frame);
    world.files.addImage(frame.files.image.win, {
      sha256: frame.imageSha256,
      format: 'png',
      width: frame.width,
      height: frame.height,
    });
    return { ...world, frame };
  };

  it('«Авто» degrids a generated frame (today’s graph and key) and leaves an imported picture alone', async () => {
    const generated = worldWith(() => REMACRI);
    const parent = await generated.source();
    await generated.submit({ frameId: parent.id, kind: 'upscale-2048' });
    await generated.settle();
    expect(generated.engine.calls.posts[0]?.degrid).toBeUndefined();
    expect(must(generated.frames.rows.at(-1)).key).toBe(todaysKey(parent.imageSha256));

    const world = withImported();
    await world.submit({ frameId: world.frame.id, kind: 'upscale-2048' });
    await world.settle();
    expect(world.engine.calls.posts[0]?.degrid).toBe(false);
    expect(must(world.frames.rows.at(-1)).key).toBe(
      postProcessKey({
        kind: 'upscale-2048',
        version: 1,
        engineLock: 'lock.fake',
        sourceSha256: world.frame.imageSha256,
        degrid: false,
      }),
    );
  });

  it('«Завжди» and «Ніколи» override the frame, by the setting and by the call', async () => {
    const always = withImported({ degrid: () => 'on' });
    await always.submit({ frameId: always.frame.id, kind: 'upscale-2048' });
    await always.settle();
    expect(always.engine.calls.posts[0]?.degrid).toBeUndefined();
    expect(must(always.frames.rows.at(-1)).key).toBe(todaysKey(always.frame.imageSha256));

    const never = worldWith(() => REMACRI, { degrid: () => 'off' });
    const parent = await never.source();
    await never.submit({ frameId: parent.id, kind: 'upscale-2048' });
    await never.settle();
    expect(never.engine.calls.posts[0]?.degrid).toBe(false);

    const perCall = worldWith(() => REMACRI, { degrid: () => 'off' });
    const source = await perCall.source();
    await perCall.submit({ frameId: source.id, kind: 'upscale-2048', degrid: 'on' });
    await perCall.settle();
    expect(perCall.engine.calls.posts[0]?.degrid).toBeUndefined();
  });
});

describe('postprocess.run refuses what does not fit', () => {
  it('refuses an upscale without a size, a size on another procedure, and a long side that is not above the frame', async () => {
    const world = worldWith(() => REMACRI);
    const parent = await world.source();

    for (const request of [
      { kind: 'upscale' as const },
      { kind: 'upscale-2048' as const, upscale: { scale: 2 } },
      { kind: 'upscale' as const, upscale: { longSide: 512 } },
      { kind: 'upscale' as const, upscale: { longSide: 16385 } },
      { kind: 'upscale' as const, upscale: { scale: 40 } },
    ]) {
      const refused = await rejection(world.submit({ frameId: parent.id, ...request }));
      expect(refused.code).toBe('INVALID_INPUT');
    }
    expect(world.jobs.records).toHaveLength(1); // only the source's own generation
  });

  it('refuses a helper of the wrong kind and a degrid on a cut-out, and stores nothing', async () => {
    const world = worldWith(() => REMACRI);
    const parent = await world.source();

    const wrongKind = await rejection(
      world.submit({
        frameId: parent.id,
        kind: 'upscale-2048',
        helper: 'cutout:birefnet.safetensors',
      }),
    );
    const noDegrid = await rejection(
      world.submit({ frameId: parent.id, kind: 'cutout', degrid: 'off' }),
    );

    expect([wrongKind.code, noDegrid.code]).toEqual(['INVALID_INPUT', 'INVALID_INPUT']);
    expect(world.jobs.records).toHaveLength(1);
    expect(world.asked).toEqual([]);
  });
});

describe('postprocess.run with no model of the kind installed', () => {
  it('refuses an upscale and a cut-out with `no-helper` and stores nothing, never fetching a default', async () => {
    const world = worldWith(() => undefined, { missingFiles: () => Promise.resolve([]) }); // an engine that loads weights
    const parent = await world.source();

    const upscale = await rejection(world.submit({ frameId: parent.id, kind: 'upscale-2048' }));
    const cutout = await rejection(world.submit({ frameId: parent.id, kind: 'cutout' }));

    expect([upscale, cutout].map((error) => [error.code, error.details])).toEqual([
      ['CONFLICT', { reason: 'no-helper', kind: 'upscaler' }],
      ['CONFLICT', { reason: 'no-helper', kind: 'cutout' }],
    ]);
    expect(world.jobs.records).toHaveLength(1); // only the source's own generation
    expect(world.turns.rows).toHaveLength(1);
  });
});
