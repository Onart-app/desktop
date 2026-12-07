/**
 * The helper model a press runs, over a catalog that answers rows (no disk, no network): the pick or the named row becomes the job's
 * helper, a file with no hash in the catalog is hashed once through `hashOf`, a row that is not on this PC is a refusal that names the
 * file, and a queued job keeps the room its own helper asked.
 */
import { JobIdSchema } from '@onart/contracts';
import { POSTPROCESS_MODELS } from '@onart/infra';
import { describe, expect, it } from 'vitest';

import { makeChooseHelper } from './helper-picks.ts';
import { helpersRefusal } from './settings-helpers.ts';
import { jobRoomOf } from './job-room.ts';

import type { HelperRow, Job } from '@onart/contracts';
import type { AdapterRegistry, JobRepository } from '@onart/core';

const row = (overrides: Partial<HelperRow> & Pick<HelperRow, 'id' | 'file'>): HelperRow => ({
  kind: 'cutout',
  name: 'BiRefNet',
  runner: 'birefnet',
  tags: [],
  source: 'huggingface',
  provider: 'huggingface',
  state: { state: 'present', name: overrides.file },
  crown: false,
  advised: false,
  removable: false,
  ...overrides,
});

const CROWN = row({
  id: 'cutout:ckpt_base.pth',
  file: 'ckpt_base.pth',
  name: 'InSPyReNet',
  runner: 'inspyrenet',
  sha256: 'a'.repeat(64),
  crown: true,
  advised: true,
  activationMb: 3072,
});
const HAND = row({ id: 'cutout:sub/mine.safetensors', file: 'sub/mine.safetensors' });
const GONE = row({
  id: 'cutout:gone.safetensors',
  file: 'gone.safetensors',
  state: { state: 'missing' },
});

/** A SeedVR2 upscaler of two files: its model and the VAE it reads. `absent` lists the roles a half-installed row lacks. */
const SEEDVR2 = row({
  id: 'upscaler:seedvr2_3b.safetensors',
  file: 'seedvr2_3b.safetensors',
  kind: 'upscaler',
  name: 'SeedVR2 3B',
  runner: 'seedvr2',
  sha256: 'd'.repeat(64),
  companions: [
    {
      role: 'vae',
      folder: 'vae',
      file: 'seedvr2_vae.safetensors',
      bytes: 5,
      sha256: 'e'.repeat(64),
    },
  ],
});
const SEEDVR2_HALF = {
  ...SEEDVR2,
  state: { state: 'missing' as const },
  absent: ['vae'],
};

const choose = (picked: HelperRow | undefined = CROWN, seed = CROWN.sha256) => {
  const hashed: [string, string][] = [];
  const rows = [CROWN, HAND, GONE, SEEDVR2, { ...SEEDVR2_HALF, id: 'upscaler:half.safetensors' }];
  const chooser = makeChooseHelper({
    catalog: {
      pickOf: (kind) => Promise.resolve({ kind, row: picked, chosen: picked !== CROWN }),
      snapshot: () =>
        Promise.resolve({
          rows,
          entries: new Map(),
          fetch: { state: 'fresh' } as never,
        }),
    },
    hashOf: (folder, name) => {
      hashed.push([folder, name]);
      return Promise.resolve('b'.repeat(64));
    },
    seedSha256: () => seed,
  });
  return { chooser, hashed };
};

describe('the helper a press runs', () => {
  it('names the default as such, with the catalog’s hash and room', async () => {
    const { chooser, hashed } = choose();

    expect(await chooser('cutout')).toEqual({
      byDefault: true,
      helper: {
        file: 'ckpt_base.pth',
        runner: 'inspyrenet',
        name: 'InSPyReNet',
        sha256: 'a'.repeat(64),
        activationMb: 3072,
      },
    });
    expect(hashed).toEqual([]);
  });

  it('names the helper in the key when the crown is on another file than the seed’s', async () => {
    const { chooser } = choose(CROWN, 'c'.repeat(64));

    expect(await chooser('cutout')).toMatchObject({ byDefault: false });
  });

  it('names a FeyNobg default in the key: only the content of the seed’s own pinned file is no name', async () => {
    const feynobg = row({
      id: 'cutout:hf/feyninc/FeyNobg/model.safetensors',
      file: 'hf/feyninc/FeyNobg/model.safetensors',
      name: 'FeyNobg',
      runner: 'nobg',
      sha256: 'f'.repeat(64),
      crown: true,
      advised: true,
    });
    const pinned = POSTPROCESS_MODELS.find((model) => model.kind === 'cutout')?.source.sha256;
    const { chooser } = choose(feynobg, pinned);

    expect(await chooser('cutout')).toMatchObject({
      byDefault: false,
      helper: { runner: 'nobg', sha256: 'f'.repeat(64) },
    });
  });

  it('refuses an InSPyReNet checkpoint in a subfolder, per call and in the settings, by its reason', async () => {
    const { chooser } = choose();

    await expect(chooser('cutout', 'cutout:sub/ckpt_base.pth')).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'subfolder' },
    });
    expect(helpersRefusal({ cutout: 'sub\\ckpt_base.pth' })).toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'helpers.cutout', reason: 'subfolder' },
    });
    expect(helpersRefusal({ cutout: 'ckpt_base.pth', upscaler: 'sub/x.pth' })).toBeUndefined();
  });

  it('hashes a hand-placed pick through its own folder when the row has no hash', async () => {
    const { chooser, hashed } = choose(HAND);

    expect(await chooser('cutout')).toMatchObject({
      byDefault: false,
      helper: { file: 'sub/mine.safetensors', sha256: 'b'.repeat(64) },
    });
    expect(hashed).toEqual([['background_removal/sub', 'mine.safetensors']]);
  });

  it('refuses a named row that is not on this PC, naming the file, and one of another kind', async () => {
    const { chooser } = choose();

    await expect(chooser('cutout', GONE.id)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'model-files', files: [{ name: 'gone.safetensors' }] },
    });
    await expect(chooser('upscaler', HAND.id)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('the helper of several files a press runs', () => {
  it('hands over the file beside the primary with its hash, and refuses a row that lacks one, naming that file', async () => {
    const { chooser } = choose();

    expect(await chooser('upscaler', SEEDVR2.id)).toMatchObject({
      byDefault: false,
      helper: {
        file: 'seedvr2_3b.safetensors',
        runner: 'seedvr2',
        companions: { vae: { file: 'seedvr2_vae.safetensors', sha256: 'e'.repeat(64) } },
      },
    });
    await expect(chooser('upscaler', 'upscaler:half.safetensors')).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'model-files', files: [{ role: 'vae', name: 'seedvr2_vae.safetensors' }] },
    });
  });
});

describe('the room a queued job asks', () => {
  const adapters = {
    get: () => ({ manifest: { catalog: { memory: { activationMb: 900 } } } }),
  } as unknown as AdapterRegistry;
  const job = { id: JobIdSchema.parse('job_0000000001'), model: 'm' } as Job;
  const jobsWith = (record: object | undefined): Pick<JobRepository, 'findRecord'> => ({
    findRecord: () => record as never,
  });

  it('is the stored helper’s for a procedure and the model’s for a generation', () => {
    expect(
      jobRoomOf(jobsWith({ postprocess: { helper: { activationMb: 3072 } } }), adapters)(job),
    ).toBe(3072);
    expect(jobRoomOf(jobsWith({ postprocess: { helper: {} } }), adapters)(job)).toBeUndefined();
    expect(jobRoomOf(jobsWith({}), adapters)(job)).toBe(900);
  });
});
