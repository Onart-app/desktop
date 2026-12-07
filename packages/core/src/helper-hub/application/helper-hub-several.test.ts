import { describe, expect, it } from 'vitest';

import { fakeSha } from '../../hub/testing/index.ts';
import {
  page,
  SEEDVR2_3B,
  SEEDVR2_7B,
  SEEDVR2_BYTES,
  SEEDVR2_VAE,
  severalFilesWorld,
} from '../testing/catalog-world.ts';

import type { LocalHelperFile } from '../domain/entry.ts';

const ID_3B = `upscaler:${SEEDVR2_3B}`;
const ID_7B = `upscaler:${SEEDVR2_7B}`;

/** A file of the SeedVR2 pair lying in a folder the scan of the kinds does not read. */
const placed = (folder: string, file: string, bytes: number): LocalHelperFile => ({
  kind: 'upscaler',
  folder,
  file,
  root: 'E:\\Models',
  readOnly: false,
  bytes,
  sha256: fakeSha(file),
});

const model3b = () => placed('diffusion_models', SEEDVR2_3B, SEEDVR2_BYTES.model3b);
const model7b = () => placed('diffusion_models', SEEDVR2_7B, SEEDVR2_BYTES.model7b);
const vae = () => placed('vae', SEEDVR2_VAE, SEEDVR2_BYTES.vae);

const rowOf = async (w: ReturnType<typeof severalFilesWorld>, id: string) =>
  (await w.catalog.list(page({ kind: ['upscaler'] }))).items.find((one) => one.id === id);

describe('a helper model of several files', () => {
  it('lists the 3B (advised) and the 7B as upscalers of runner seedvr2 with their VAE, the licence and the size of all their files', async () => {
    const w = severalFilesWorld();
    expect(await rowOf(w, ID_3B)).toMatchObject({
      runner: 'seedvr2',
      license: 'Apache-2.0',
      advised: true,
      crown: false,
      bytes: SEEDVR2_BYTES.model3b + SEEDVR2_BYTES.vae,
      companions: [{ role: 'vae', folder: 'vae', file: SEEDVR2_VAE, bytes: SEEDVR2_BYTES.vae }],
      state: { state: 'missing' },
    });
    expect(await rowOf(w, ID_7B)).toMatchObject({ runner: 'seedvr2', advised: false });
  });

  it('plans both pinned files into their folders with an origin each, then only the files that are absent', async () => {
    const w = severalFilesWorld();
    const both = await w.plan(ID_3B);
    expect(both).toMatchObject({
      kind: 'ready',
      files: [
        {
          source: { folder: 'diffusion_models', sha256: fakeSha(SEEDVR2_3B) },
          origin: { folder: 'diffusion_models', file: SEEDVR2_3B },
        },
        {
          source: { folder: 'vae', sha256: fakeSha(SEEDVR2_VAE) },
          origin: { folder: 'vae', file: SEEDVR2_VAE },
        },
      ],
    });

    // the 3B is installed: the 7B finds its VAE placed and fetches its model alone
    w.folders.beside.push(model3b(), vae());
    expect((await rowOf(w, ID_3B))?.state).toMatchObject({ state: 'present' });
    const next = await w.plan(ID_7B);
    expect(next.kind === 'ready' ? next.files.map((one) => one.origin.file) : []).toEqual([
      SEEDVR2_7B,
    ]);
  });

  it('reads missing with the part named while one file lacks, and fetches that file alone', async () => {
    const w = severalFilesWorld();
    w.folders.beside.push(model3b());
    expect(await rowOf(w, ID_3B)).toMatchObject({ state: { state: 'missing' }, absent: ['vae'] });
    const plan = await w.plan(ID_3B);
    expect(plan.kind === 'ready' ? plan.files.map((one) => one.origin.file) : []).toEqual([
      SEEDVR2_VAE,
    ]);
  });

  it('gives the VAE to the rows that stand on it: the 3B alone while the 7B is absent, both once it is placed', async () => {
    const w = severalFilesWorld();
    w.folders.beside.push(model3b(), vae());
    const idsOfVae = async () =>
      (await w.catalog.disks()).find((disk) => disk.file === SEEDVR2_VAE)?.ids;
    expect(await idsOfVae()).toEqual([ID_3B]);
    w.folders.beside.push(model7b());
    expect(await idsOfVae()).toEqual([ID_3B, ID_7B]);
  });
});
