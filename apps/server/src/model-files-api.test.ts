/**
 * `models.files` and `models.download` plus the `models.download` events on a studio
 * started on port 0; the model roots are temp folders and the sources a fake HTTP host
 * (`testing/model-world.ts`): the user's model folders and the network are never touched.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { ModelTargetFilesSchema, TEXT_ENCODER_ROLE } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  DIFFUSION,
  DIFFUSION_INT4,
  fileOf,
  MODEL,
  otherModel,
  put,
  qwen,
  REMACRI,
  startRealStudio,
  startStudio,
  stateOf,
  tree,
  useModelWorld,
  VAE,
  world,
} from './testing/model-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { waitFor } from '@onart/contracts/testing';

useModelWorld();

describe('models.files', () => {
  it('lists every target with missing, damaged and present files over a read-only root, the studio’s only one on the guarded drive', async () => {
    put(world.readOnlyRoot, VAE);
    put(world.readOnlyRoot, DIFFUSION, Buffer.alloc(10));
    const { client } = await startStudio({ roots: [{ path: world.readOnlyRoot, readOnly: true }] });

    const targets = await client.models.files();

    expect(targets.every((target) => ModelTargetFilesSchema.safeParse(target).success)).toBe(true);
    expect(targets.map((target) => [target.id, target.kind, target.complete])).toEqual([
      [MODEL, 'model', false],
      ['upscale-2048', 'postprocess', false],
    ]);
    expect(fileOf(targets, MODEL, 'vae')?.status).toMatchObject({
      state: 'present',
      root: world.readOnlyRoot,
      readOnly: true,
    });
    expect(fileOf(targets, MODEL, 'diffusion')?.status).toMatchObject({
      state: 'damaged',
      reason: 'size',
      readOnly: true,
    });
    // the crown stands on one variant of the role, the studio's own pick, whatever is stored
    const diffusion = targets
      .find((target) => target.id === MODEL)
      ?.files.filter((file) => file.role === 'diffusion');
    expect(diffusion?.filter((file) => file.variant?.recommended === true)).toHaveLength(1);
    expect(fileOf(targets, 'upscale-2048', 'upscale-2048')).toMatchObject({
      name: REMACRI.name,
      folder: 'upscale_models',
      bytes: REMACRI.source.bytes,
      status: { state: 'missing' },
    });
  });

  it('names on a file the other installed models that need it, and no model that is not installed', async () => {
    put(world.writableRoot, DIFFUSION);
    put(world.writableRoot, VAE);
    const { client } = await startStudio({ manifests: [qwen(), otherModel()] });
    const usedBy = async () =>
      fileOf(await client.models.files({ models: [MODEL] }), MODEL, 'vae')?.usedBy;

    expect(await usedBy()).toBeUndefined(); // Other has no weights here: it is not installed

    put(world.writableRoot, DIFFUSION_INT4); // Other's own weights
    expect(await usedBy()).toEqual(['Other']);
  });
});

describe('models.download', () => {
  it('downloads into the models folder and reports it', async () => {
    put(world.writableRoot, VAE); // whole there: only the diffusion file is fetched
    const { client, downloads } = await startStudio();

    const started = await client.models.download({ targets: [MODEL] });

    expect(started.queued).toEqual([
      { target: MODEL, role: 'diffusion', variant: 'int8', name: DIFFUSION.name },
    ]);
    await waitFor(
      () => stateOf(downloads(), DIFFUSION.name).includes('downloaded'),
      'the diffusion file',
    );

    const events = downloads();
    expect(stateOf(events, DIFFUSION.name)[0]).toBe('queued');
    expect(stateOf(events, DIFFUSION.name).at(-1)).toBe('downloaded');
    const last = events.findLast((event) => event.name === DIFFUSION.name);
    expect(last).toMatchObject({ received: 150_000, total: 150_000, percent: 100 });
    const percents = events.filter((e) => e.name === DIFFUSION.name).map((e) => e.percent);
    expect(percents).toEqual([...percents].sort((a, b) => a - b));
    expect(existsSync(join(world.writableRoot, 'diffusion_models', DIFFUSION.name))).toBe(true);

    const files = await client.models.files();
    expect(fileOf(files, MODEL, 'diffusion')).toMatchObject({
      status: { state: 'present', root: world.writableRoot, readOnly: false },
    });
    expect(fileOf(files, MODEL, 'diffusion')?.download).toBeUndefined();
    expect(files.find((target) => target.id === MODEL)?.complete).toBe(true);
  });

  it('refuses the file a SeedVR2 pick lacks beside its model, naming it, since the helper catalog installs it', async () => {
    const model = join(
      world.writableRoot,
      'diffusion_models',
      'seedvr2_3b_int8_convrot.safetensors',
    );
    mkdirSync(dirname(model), { recursive: true });
    writeFileSync(model, Buffer.alloc(8));
    const { client, downloads } = await startStudio();
    await client.settings.set({ helpers: { upscaler: 'seedvr2_3b_int8_convrot.safetensors' } });

    const refused = await refusalOf(client.models.download({ targets: ['upscale-2048'] }));

    expect(refused.code).toBe('CONFLICT');
    expect(refused.data).toMatchObject({
      reason: 'helper-file',
      target: 'upscale-2048',
      name: 'seedvr2_ema_vae_fp16.safetensors',
    });
    expect(downloads()).toEqual([]);
  });

  it('downloads one file at a time, in the order asked, and skips what is present', async () => {
    put(world.writableRoot, VAE);
    const { client, downloads } = await startStudio();

    const started = await client.models.download({
      files: [
        { target: 'upscale-2048', role: 'upscale-2048' },
        { target: MODEL, role: 'vae' },
        { target: MODEL, role: 'diffusion' },
      ],
    });

    expect(started.queued.map((one) => one.name)).toEqual([REMACRI.name, DIFFUSION.name]);
    await waitFor(() => stateOf(downloads(), DIFFUSION.name).includes('downloaded'), 'both files');
    const order = downloads()
      .filter((event) => event.state === 'downloaded' || event.state === 'downloading')
      .map((event) => `${event.name}:${event.state}`);
    expect(order.indexOf(`${REMACRI.name}:downloaded`)).toBeLessThan(
      order.indexOf(`${DIFFUSION.name}:downloading`),
    );
    expect(stateOf(downloads(), VAE.name)).toEqual([]);
  });

  it('refuses an unknown target, file or variant, and a repeat of nothing is a no-op', async () => {
    put(world.writableRoot, REMACRI);
    const { client, downloads } = await startStudio();

    expect(await refusalOf(client.models.download({ targets: ['nope'] }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(
      await refusalOf(client.models.download({ files: [{ target: MODEL, role: 'clip' }] })),
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect(await client.models.download({ targets: ['upscale-2048'] })).toEqual({ queued: [] });
    const variant = await refusalOf(
      client.models.download({ files: [{ target: MODEL, role: 'diffusion', variant: 'q2' }] }),
    );
    const postprocess = await refusalOf(
      client.models.download({
        files: [{ target: 'upscale-2048', role: 'upscale-2048', variant: 'int8' }],
      }),
    );
    expect(variant).toMatchObject({ code: 'NOT_FOUND', data: { variant: 'q2' } });
    expect(postprocess.code).toBe('NOT_FOUND');
    expect(downloads()).toEqual([]);
  });

  it('refuses a file damaged in the read-only root, the studio’s only one on the guarded drive', async () => {
    put(world.readOnlyRoot, DIFFUSION, Buffer.alloc(10));
    const before = tree(world.readOnlyRoot);
    const { client, downloads } = await startStudio({
      roots: [{ path: world.readOnlyRoot, readOnly: true }],
    });

    const refused = await refusalOf(client.models.download({ targets: [MODEL] }));

    expect(refused.code).toBe('CONFLICT');
    expect(refused.data).toMatchObject({ reason: 'shadowed', role: 'diffusion' });
    expect(tree(world.readOnlyRoot)).toEqual(before);
    expect(downloads()).toEqual([]);
  });

  it('refuses with a reason when no writable root exists, and writes nothing', async () => {
    const { client, downloads } = await startStudio({
      roots: [{ path: world.readOnlyRoot, readOnly: true }],
    });

    const refused = await refusalOf(client.models.download({ targets: [MODEL] }));

    expect(refused.code).toBe('CONFLICT');
    expect(refused.data).toMatchObject({ reason: 'no-model-root' });
    expect(tree(world.readOnlyRoot)).toEqual([]);
    expect(downloads()).toEqual([]);
  });

  it('checks the free space for the files of this call only, before the first byte', async () => {
    const { client, downloads } = await startStudio({
      downloader: {
        disk: { usage: () => Promise.resolve({ freeBytes: 99_999, totalBytes: 1e9 }) },
      },
    });

    const whole = await refusalOf(client.models.download({ targets: [MODEL] }));
    const one = await refusalOf(
      client.models.download({ files: [{ target: MODEL, role: 'diffusion', variant: 'int4' }] }),
    );

    expect(whole.code).toBe('CONFLICT');
    expect(whole.data).toMatchObject({ reason: 'low-disk', needBytes: 270_000, freeBytes: 99_999 });
    expect(one.data).toMatchObject({ reason: 'low-disk', needBytes: 100_000 });
    expect(downloads()).toEqual([]);
    expect(tree(world.writableRoot)).toEqual([]);
  });

  it('leaves a damaged copy in our own root alone and says so', async () => {
    const path = put(world.writableRoot, REMACRI, Buffer.alloc(REMACRI.source.bytes, 7));
    const { client, downloads } = await startStudio();
    expect(
      fileOf(await client.models.files(), 'upscale-2048', 'upscale-2048')?.status,
    ).toMatchObject({
      state: 'damaged',
      reason: 'sha256',
      readOnly: false,
    });

    await client.models.download({ targets: ['upscale-2048'] });
    await waitFor(() => stateOf(downloads(), REMACRI.name).includes('failed'), 'the refusal');

    const failed = downloads().find((event) => event.state === 'failed');
    expect(failed?.error?.reason).toBe('exists');
    expect(failed?.error?.message).toMatch(/damaged/);
    expect(existsSync(path)).toBe(true);
  });
});

describe('models.files and models.download with variants', () => {
  it('lists the real manifests and every role x variant of Qwen, the defaults chosen', async () => {
    const { client } = await startRealStudio();

    // no file of Qwen is here, so the «Встановлені» view lists only the post-processing models; Qwen is asked for by name
    const installed = await client.models.files();
    expect(installed.map((target) => target.id)).toEqual([
      'upscale-2048',
      'cutout',
      'preview-decoder',
    ]);
    const targets = [...(await client.models.files({ models: [MODEL] })), ...installed];
    // the SPA finds the encoder row by this role: the listing must send the manifest's own key
    expect(fileOf(targets, MODEL, TEXT_ENCODER_ROLE)?.name).toMatch(/\.safetensors$/);
    const rows = targets.find((target) => target.id === MODEL)?.files ?? [];

    expect(rows.map((row) => `${row.role}/${row.variant?.id ?? ''}`)).toEqual([
      'diffusion/bf16',
      'diffusion/int8_convrot',
      'diffusion/int4_convrot',
      'textEncoder/bf16',
      'textEncoder/int8_convrot',
      'textEncoder/w4a8',
      'vae/bf16',
    ]);
    expect(rows.filter((row) => row.variant?.chosen).map((row) => row.variant?.id)).toEqual([
      'int8_convrot',
      'int8_convrot',
      'bf16',
    ]);
    expect(rows.find((row) => row.variant?.id === 'int4_convrot')?.variant).toMatchObject({
      label: 'INT4',
      origin: 'community',
      default: false,
      cpu: false,
    });
    // the post-processing models have no variants
    const upscale = targets.find((target) => target.id === 'upscale-2048');
    expect(upscale?.files.every((row) => row.variant === undefined)).toBe(true);
  });

  it('downloads a variant that is not chosen when a file ref names it, and says which', async () => {
    const { client, downloads } = await startStudio();

    const started = await client.models.download({
      files: [{ target: MODEL, role: 'diffusion', variant: 'int4' }],
    });

    expect(started.queued).toEqual([
      { target: MODEL, role: 'diffusion', variant: 'int4', name: DIFFUSION_INT4.name },
    ]);
    await waitFor(
      () => stateOf(downloads(), DIFFUSION_INT4.name).includes('downloaded'),
      'the int4 file',
    );
    const events = downloads().filter((event) => event.name === DIFFUSION_INT4.name);
    expect(events.every((event) => event.variant === 'int4')).toBe(true);
    expect(existsSync(join(world.writableRoot, 'diffusion_models', DIFFUSION_INT4.name))).toBe(
      true,
    );
    expect(existsSync(join(world.writableRoot, 'diffusion_models', DIFFUSION.name))).toBe(false);
    const files = await client.models.files();
    expect(fileOf(files, MODEL, 'diffusion', 'int4')?.status.state).toBe('present');
    expect(files.find((target) => target.id === MODEL)?.complete).toBe(false);
  });

  it('takes the chosen variant for a whole target and for a ref with no variant', async () => {
    world.slow = true;
    const { client } = await startStudio();
    await client.settings.set({ models: { variants: { [MODEL]: { diffusion: 'int4' } } } });

    const targets = await client.models.download({ targets: [MODEL] });
    const ref = await client.models.download({ files: [{ target: MODEL, role: 'diffusion' }] });

    expect(targets.queued.map((one) => one.name)).toEqual([DIFFUSION_INT4.name, VAE.name]);
    expect(ref.queued).toEqual([
      { target: MODEL, role: 'diffusion', variant: 'int4', name: DIFFUSION_INT4.name },
    ]);
  });

  it('keeps two variants of one role apart in the queue and in the listing', async () => {
    world.slow = true;
    const { client, downloads } = await startStudio();

    const started = await client.models.download({
      files: [
        { target: MODEL, role: 'diffusion', variant: 'int4' },
        { target: MODEL, role: 'diffusion', variant: 'int8' },
      ],
    });

    expect(started.queued.map((one) => one.variant)).toEqual(['int4', 'int8']);
    await waitFor(() => stateOf(downloads(), DIFFUSION_INT4.name).includes('downloading'), 'int4');
    const files = await client.models.files();
    expect(fileOf(files, MODEL, 'diffusion', 'int4')?.download?.state).toBe('downloading');
    expect(fileOf(files, MODEL, 'diffusion', 'int8')?.download).toMatchObject({ state: 'queued' });
    const again = await client.models.download({
      files: [{ target: MODEL, role: 'diffusion', variant: 'int8' }],
    });
    expect(again.queued.map((one) => one.variant)).toEqual(['int8']);
    expect(stateOf(downloads(), DIFFUSION.name).filter((state) => state === 'queued')).toHaveLength(
      1,
    );
    const cancelled = await client.models.cancelDownload();
    expect(cancelled.cancelled.map((one) => one.variant)).toEqual(['int4', 'int8']);
  });
});

describe('models.downloads', () => {
  it('lists the running file with its progress and the queued ones in order, and nothing once they are stopped', async () => {
    world.slow = true;
    const { client, downloads } = await startStudio();
    expect(await client.models.downloads()).toEqual({ downloads: [] });
    await client.models.download({ targets: [MODEL, 'upscale-2048'] });
    // The first `downloading` event can come before a byte does: wait for the bytes the assertion reads.
    await waitFor(
      () => downloads().some((one) => one.name === DIFFUSION.name && one.received > 0),
      'the first bytes of the diffusion file',
    );

    const { downloads: listed } = await client.models.downloads();

    expect(
      listed.map((one) => [one.catalog, 'target' in one ? one.target : '', one.name, one.state]),
    ).toEqual([
      ['models', MODEL, DIFFUSION.name, 'downloading'],
      ['models', MODEL, VAE.name, 'queued'],
      ['models', 'upscale-2048', REMACRI.name, 'queued'],
    ]);
    expect(listed[0]).toMatchObject({
      role: 'diffusion',
      modelName: 'Qwen-Image 2.1',
      total: DIFFUSION.source.bytes,
    });
    expect(listed[0]?.received).toBeGreaterThan(0);

    await client.models.cancelDownload();
    expect(await client.models.downloads()).toEqual({ downloads: [] });
  });
});

describe('studio shutdown', () => {
  it('aborts a running download well inside the launcher budget and keeps the .part', async () => {
    world.slow = true;
    const { app, client, downloads } = await startStudio();
    await client.models.download({ targets: ['upscale-2048'] });
    await waitFor(() => stateOf(downloads(), REMACRI.name).includes('downloading'), 'progress');

    const started = Date.now();
    await app.stop();

    expect(Date.now() - started).toBeLessThan(10_000);
    expect(existsSync(join(world.writableRoot, 'upscale_models', `${REMACRI.name}.part`))).toBe(
      true,
    );
    expect(existsSync(join(world.writableRoot, 'upscale_models', REMACRI.name))).toBe(false);
  });
});

describe('models.openFolder', () => {
  it('opens the folder of the chosen main weights file and refuses a model that has none here', async () => {
    const opened: string[] = [];
    const opener = {
      open: (path: string) => {
        opened.push(path);
        return Promise.resolve();
      },
    };
    put(world.writableRoot, VAE);
    const { client } = await startStudio({ opener });

    // a shared VAE alone is no installed model; neither is an unknown id
    expect((await refusalOf(client.models.openFolder({ id: MODEL }))).code).toBe('NOT_FOUND');
    expect((await refusalOf(client.models.openFolder({ id: 'nobody' }))).code).toBe('NOT_FOUND');
    expect(opened).toEqual([]);

    put(world.writableRoot, DIFFUSION_INT4); // another variant, not the chosen one
    const chosen = put(world.writableRoot, DIFFUSION);
    expect(await client.models.openFolder({ id: MODEL })).toEqual({ opened: true });
    expect(opened).toEqual([dirname(chosen)]);
  });
});

describe('models.openFolder with a drop folder', () => {
  it('opens the checkpoints or diffusion_models folder of the first writable root, made when absent, and nothing outside the two', async () => {
    const opened: string[] = [];
    const opener = {
      open: (path: string) => {
        opened.push(path);
        return Promise.resolve();
      },
    };
    const { client } = await startStudio({ opener });
    const folder = (name: string) => join(world.writableRoot, name);
    expect(existsSync(folder('checkpoints'))).toBe(false);

    expect(await client.models.openFolder({ drop: 'checkpoints' })).toEqual({ opened: true });
    expect(await client.models.openFolder({ drop: 'diffusion_models' })).toEqual({ opened: true });
    expect(opened).toEqual([folder('checkpoints'), folder('diffusion_models')]);
    expect(existsSync(folder('checkpoints'))).toBe(true);
    expect(existsSync(folder('diffusion_models'))).toBe(true);

    // no third place: `unet` is read, never dropped into
    const outside = client.models.openFolder({ drop: 'unet' } as never);
    expect((await refusalOf(outside)).code).toBe('INVALID_INPUT');
    expect(opened).toHaveLength(2);
  });
});
