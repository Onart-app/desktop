import { describe, expect, it } from 'vitest';

import { makeThumbIndex } from '../../hub/index.ts';
import { reasonOf } from '../../template-catalog/index.ts';
import { settle } from '../../testing/index.ts';
import { BUDGET, makeFakeDiffusionHub } from '../testing/hub.ts';

import type { FakeFile, FakeRepo } from '../testing/hub.ts';

const NOOB = 'base_model:finetune:Laxhar/noobai-XL-1.1';

const repo = (id: string, files: readonly FakeFile[], extra: Partial<FakeRepo> = {}): FakeRepo => ({
  id,
  files,
  ...extra,
});

const SDXL = repo('acme/sdxl-finetune', [{ path: 'm.safetensors', gib: 6.9, shapes: 'sdxl' }], {
  downloads: 900,
});
const FLUX = repo('acme/flux-finetune', [{ path: 'f.safetensors', gib: 11.9, shapes: 'flux' }], {
  downloads: 800,
  license: 'other',
  tags: ['text-to-image', 'nsfw'],
});
const MYSTERY = repo('acme/mystery', [{ path: 'x.safetensors', gib: 4, shapes: 'unknown' }], {
  downloads: 300,
});
const ENCODER = repo('acme/encoder', [{ path: 'te.safetensors', gib: 9, shapes: 'encoder' }], {
  downloads: 200,
});
const FOLDERS = repo(
  'acme/pipeline',
  [
    { path: 'model_index.json', gib: 0.001 },
    { path: 'unet/diffusion_pytorch_model.safetensors', gib: 5 },
  ],
  { downloads: 100 },
);
const LORA = repo('acme/a-lora', [{ path: 'l.safetensors', gib: 1.2, shapes: 'sdxl' }], {
  downloads: 5000,
  tags: ['text-to-image', 'lora'],
});

/** A door whose lists name the repos above, the wide window and a family's finetunes (SDXL's twice: one repo, one row). */
function door() {
  const world = makeFakeDiffusionHub();
  for (const one of [SDXL, FLUX, MYSTERY, ENCODER, FOLDERS, LORA]) {
    world.seed(one, 'text-to-image');
  }
  world.seed(SDXL, NOOB);
  return world;
}

type Door = ReturnType<typeof door>;

/** What the user's list shows after the rows he sees were read in the background and the notice went out. */
async function shownAfterFill(world: Door, search?: string) {
  const first = await world.hub.rows({ search, budget: BUDGET });
  world.hub.fill(first.rows.map((row) => row.hub?.repo ?? ''));
  await world.hub.settled();
  world.time.advance(2_000);
  return { first: first.rows, rows: (await world.hub.rows({ search, budget: BUDGET })).rows };
}

const byRepo = <Row extends { hub?: { repo: string } | undefined }>(
  rows: readonly Row[],
  id: string,
): Row | undefined => rows.find((row) => row.hub?.repo === id);

describe('the list of the Hugging Face door', () => {
  it('lists the most downloaded repos and the families’ finetunes once each, LoRAs left out, in the order of downloads', async () => {
    const { first } = await shownAfterFill(door());
    expect(first.map((row) => row.hub?.repo)).toEqual([
      'acme/sdxl-finetune',
      'acme/flux-finetune',
      'acme/mystery',
      'acme/encoder',
    ]);
    expect(first.every((row) => row.source === 'hub' && row.provider === 'huggingface')).toBe(true);
    expect(first.every((row) => row.hub?.state === 'pending')).toBe(true);
  });

  it('judges the rows the user sees by their headers: what runs or can be chosen stays, a part of a model goes', async () => {
    const { rows } = await shownAfterFill(door());
    expect(rows.map((row) => [row.hub?.repo, row.hub?.state])).toEqual([
      ['acme/sdxl-finetune', 'runs'],
      ['acme/flux-finetune', 'runs'],
      ['acme/mystery', 'choose'],
    ]);
    expect(byRepo(rows, 'acme/sdxl-finetune')).toMatchObject({
      hub: { family: 'sdxl', file: 'm.safetensors' },
      modes: ['t2i'],
      fit: 'full',
      installed: 'none',
    });
    // the FLUX-like file runs with the family's encoder and VAE, which are part of the size
    const flux = byRepo(rows, 'acme/flux-finetune');
    expect(flux?.bytes).toBeGreaterThan(Math.round(11.9 * 1024 ** 3));
    expect(flux).toMatchObject({ maker: 'acme', hub: { adult: true }, license: { name: 'other' } });
    expect(byRepo(rows, 'acme/mystery')?.unbuilt).toBe(reasonOf('unread').text);
  });

  it('carries no «not verified» word on a repo row: the mark is his own files', async () => {
    const { rows } = await shownAfterFill(door());
    expect(rows.map((row) => row.hub !== undefined && 'verified' in row.hub)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('leaves the rows nobody sees unread: only the repos handed to the reader cost a call', async () => {
    const world = door();
    await world.hub.rows({ budget: BUDGET });
    expect(world.client.calls.filter((call) => call.startsWith('repo:'))).toEqual([]);
    world.hub.fill(['acme/sdxl-finetune']);
    await world.hub.settled();
    expect(world.client.calls.filter((call) => call.startsWith('repo:'))).toEqual([
      'repo:acme/sdxl-finetune',
    ]);
  });
});

describe('a wide search', () => {
  it('shows the repos that cannot run, each with its reason', async () => {
    const world = door();
    world.seed(ENCODER, 'search:encoder');
    world.seed(FOLDERS, 'search:encoder');
    const { rows } = await shownAfterFill(world, 'encoder');
    expect(rows.map((row) => [row.hub?.repo, row.hub?.state, row.hub?.refusal])).toEqual([
      ['acme/encoder', 'refused', 'part'],
      ['acme/pipeline', 'refused', 'diffusers'],
    ]);
    expect(byRepo(rows, 'acme/pipeline')?.unbuilt).toBe(reasonOf('diffusers').text);
    expect(byRepo(rows, 'acme/encoder')?.unbuilt).toEqual(expect.any(String));
  });
});

describe('the list that is not here yet', () => {
  it('is not waited for: the rows come without it and a notice says when it has arrived', async () => {
    const world = door();
    const release = world.client.hold('list');
    const waiting = world.hub.rows({ budget: BUDGET });
    world.time.advance(400);
    expect((await waiting).rows).toEqual([]);
    expect(world.announced).toEqual([]);
    release();
    await settle();
    expect(world.announced).toEqual(['changed']);
    expect((await world.hub.rows({ budget: BUDGET })).rows).toHaveLength(4);
  });
});

describe('a studio that stops while the list is on its way', () => {
  it('announces nothing when the list arrives after the stop', async () => {
    const stopping = new AbortController();
    const world = makeFakeDiffusionHub({ signal: stopping.signal });
    world.seed(SDXL, 'text-to-image');
    const release = world.client.hold('list');
    const waiting = world.hub.rows({ budget: BUDGET });
    world.time.advance(400);
    await waiting;
    stopping.abort();
    release();
    await settle();
    expect(world.announced).toEqual([]);
  });
});

describe('a gated repo', () => {
  const GATED = repo('acme/gated', [{ path: 'g.safetensors', gib: 10, shapes: 'flux' }], {
    gated: true,
    downloads: 50,
  });

  it('is listed with the token it asks and is not read until the token is stored', async () => {
    const world = makeFakeDiffusionHub();
    world.seed(GATED, 'text-to-image');
    const { rows } = await shownAfterFill(world);
    expect(rows[0]?.hub).toMatchObject({ state: 'gated', needsKey: 'huggingface' });
    expect(world.client.calls.filter((call) => call.startsWith('repo:'))).toEqual([]);
    const keyed = makeFakeDiffusionHub({ keyStored: true });
    keyed.seed(GATED, 'text-to-image');
    expect((await shownAfterFill(keyed)).rows[0]?.hub).toMatchObject({ state: 'runs' });
  });
});

describe('a repo’s page', () => {
  it('lists every model file with how the studio reads it and the family’s licence beside the repo’s', async () => {
    const world = door();
    const files: FakeFile[] = [
      { path: 'flux-fp8.safetensors', gib: 11.9, shapes: 'flux' },
      { path: 'flux-bf16.safetensors', gib: 23.8, shapes: 'flux' },
      { path: 'te.safetensors', gib: 9, shapes: 'encoder' },
      { path: 'tiny.safetensors', gib: 0.1, shapes: 'flux' },
    ];
    world.seed(repo('acme/many', files, { license: 'apache-2.0' }));
    world.client.content.readmes['acme/many'] = '# Many\n\nA FLUX finetune.';
    const page = await world.hub.page({
      repo: 'acme/many',
      budget: BUDGET,
      thumbs: makeThumbIndex(),
    });
    expect(page.files.map((file) => [file.path, file.state, file.chosen])).toEqual([
      ['flux-bf16.safetensors', 'runs', undefined],
      ['flux-fp8.safetensors', 'runs', true],
      ['te.safetensors', 'refused', undefined],
    ]);
    expect(page.row.hub).toMatchObject({
      state: 'runs',
      file: 'flux-fp8.safetensors',
      runnable: 2,
    });
    expect(page.row.license).toMatchObject({ name: 'apache-2.0', commercial: 'yes' });
    expect(page.familyLicense).toMatchObject({ commercial: 'no' });
    expect(page.readme).toContain('A FLUX finetune.');
  });
});
