import { isUrlVariant, TEXT_ENCODER_ROLE } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { reasonOf } from '../../template-catalog/index.ts';
import { BUDGET, detailOf, fakeFamily, readOf } from '../testing/hub.ts';
import { modelFilesSummary } from '../domain/catalog-row.ts';
import { hubModelId, modelFiles } from '../domain/hub-repo.ts';
import { hubRow } from '../domain/hub-row.ts';
import { viewHubRepo } from '../domain/hub-verdict.ts';
import { fitDefaultVariants } from '../domain/variant-pick.ts';

import type { FakeFile, FakeRepo } from '../testing/hub.ts';
import type { MemoryBudget } from '../domain/catalog-row.ts';

const family = fakeFamily();

/** The verdict of a repo made of `files`, each read as its fake header says; a file with no header stays unread. */
const viewOf = (files: readonly FakeFile[], budget: MemoryBudget = BUDGET) => {
  const repo: FakeRepo = { id: 'acme/model', files };
  const raw = detailOf(repo);
  const headers = new Map(
    raw.siblings.flatMap((sibling) => {
      const shapes = files.find((file) => file.path === sibling.path)?.shapes;
      return shapes === undefined || sibling.sha256 === undefined
        ? []
        : [[sibling.sha256, readOf(shapes)] as const];
    }),
  );
  return viewHubRepo({
    id: hubModelId(repo.id),
    repo: raw,
    detailed: true,
    read: (file) => headers.get(file.sha256),
    family,
    budget,
  });
};

describe('a repo whose file runs', () => {
  it('runs a whole checkpoint on its family’s graph, the file swapped in', () => {
    const view = viewOf([{ path: 'm.safetensors', gib: 6.9, shapes: 'sdxl' }]);
    expect(view).toMatchObject({ state: 'runs', runnable: 1 });
    expect(view.main?.judgement).toMatchObject({ family: 'sdxl', familyFrom: 'file' });
  });

  it('runs a bare file of a family with the family’s encoder and VAE counted in its set', () => {
    const view = viewOf([{ path: 'flux.safetensors', gib: 11.9, shapes: 'flux' }]);
    expect(view.main?.judgement?.family).toBe('flux');
    // the file, the encoder and the VAE of the family's entry: the set is bigger than the file
    expect(view.main?.setBytes).toBeGreaterThan(view.main?.file.bytes ?? Infinity);
  });

  it('says in its row the size the page totals: the chosen variant of each part, never the sum of every variant', () => {
    const [flux, ...rest] = family.entries.filter((entry) => entry.manifest.id === 'flux');
    const encoder = flux?.manifest.sources?.[TEXT_ENCODER_ROLE];
    const standard = encoder?.variants
      .filter(isUrlVariant)
      .find((variant) => variant.id === encoder.default);
    if (flux === undefined || encoder === undefined || standard === undefined) {
      throw new Error('the fake family has no text encoder');
    }
    // the encoder comes in two files: the family's own and a smaller one that is not the pick
    const small = { ...standard, id: 'small', bytes: standard.bytes / 4, sha256: 'f'.repeat(64) };
    const withVariants = {
      ...flux,
      manifest: {
        ...flux.manifest,
        sources: {
          ...flux.manifest.sources,
          [TEXT_ENCODER_ROLE]: { ...encoder, variants: [...encoder.variants, small] },
        },
      },
    };
    const budget = { gpuTotalMb: 24 * 1024, ramTotalMb: 64 * 1024 };
    const repo = detailOf({
      id: 'acme/model',
      files: [{ path: 'f.safetensors', gib: 11.9, shapes: 'flux' }],
    });
    const view = viewHubRepo({
      id: hubModelId(repo.id),
      repo,
      detailed: true,
      read: () => readOf('flux'),
      family: { ...family, entries: [withVariants, ...rest] },
      budget,
    });

    const row = hubRow({
      repo,
      id: hubModelId(repo.id),
      place: 0,
      view,
      budget,
      labels: () => undefined,
    });

    // the install of that repo lists the same files: the judged entry's manifest, each role at its chosen variant
    const manifest = view.main?.judgement?.entry?.manifest;
    if (manifest === undefined) {
      throw new Error('the repo did not run');
    }
    const chosen = fitDefaultVariants(manifest, budget.gpuTotalMb);
    expect(row.bytes).toBe(modelFilesSummary(manifest, [], chosen).bytes);
    expect(row.bytes).toBeLessThan(
      Object.values(manifest.sources ?? {}).reduce(
        (sum, role) => sum + role.variants.reduce((all, variant) => all + variant.bytes, 0),
        0,
      ),
    );
  });

  it('runs a whole file no entry knows on the generic graph', () => {
    const view = viewOf([{ path: 'sd15.safetensors', gib: 2, shapes: 'stranger' }]);
    expect(view).toMatchObject({ state: 'runs' });
    expect(view.main?.judgement?.family).toBeUndefined();
  });

  it('runs a bare-shaped file on the checkpoint entry whose signature its header holds', () => {
    const view = viewOf([{ path: 'o1.safetensors', gib: 8, shapes: 'o1' }]);
    expect(view.main).toMatchObject({ state: 'runs', folder: 'checkpoints' });
    expect(view.main?.judgement?.family).toBe('o1');
  });
});

describe('the file a repo stands for', () => {
  const files: FakeFile[] = [
    { path: 'flux-fp8.safetensors', gib: 12, shapes: 'flux' },
    { path: 'flux-bf16.safetensors', gib: 30, shapes: 'flux' },
  ];

  it('is the biggest that fits the GPU, the smallest when none does, the biggest while the GPU is unread', () => {
    expect(viewOf(files).main?.file.path).toBe('flux-fp8.safetensors');
    expect(viewOf(files, { gpuTotalMb: 8192, ramTotalMb: null }).main?.file.path).toBe(
      'flux-fp8.safetensors',
    );
    expect(viewOf(files, { gpuTotalMb: null, ramTotalMb: null }).main?.file.path).toBe(
      'flux-bf16.safetensors',
    );
  });
});

describe('a repo that cannot run says why', () => {
  it.each([
    ['a text encoder', 'encoder', 'part'],
    ['a ControlNet', 'controlnet', 'part'],
    ['a quant layout the engine cannot load', 'torchao', 'format'],
    ['a family the engine waits for', 'waiting', 'engine'],
  ] as const)('%s', (_name, shapes, refusal) => {
    const view = viewOf([{ path: 'part.safetensors', gib: 5, shapes }]);
    expect(view).toMatchObject({ state: 'refused', refusal, runnable: 0 });
    expect(view.reason).toBe(view.files[0]?.reason);
  });

  it('is made of Diffusers folders only, or of no file of a model at all', () => {
    const folders = detailOf({
      id: 'acme/pipeline',
      files: [
        { path: 'model_index.json', gib: 0.001 },
        { path: 'unet/diffusion_pytorch_model.safetensors', gib: 5 },
        { path: 'vae/diffusion_pytorch_model.safetensors', gib: 1.5 },
      ],
    });
    const options = { id: 'x', detailed: true, read: () => undefined, family, budget: BUDGET };
    expect(viewHubRepo({ ...options, repo: folders })).toMatchObject({
      state: 'refused',
      reason: reasonOf('diffusers').text,
      cause: { code: 'diffusers' },
      refusal: 'diffusers',
    });
    const small = detailOf({ id: 'acme/tiny', files: [{ path: 'embed.safetensors', gib: 0.01 }] });
    expect(modelFiles(small)).toEqual([]);
    expect(viewHubRepo({ ...options, repo: small })).toMatchObject({
      reason: reasonOf('no-file').text,
      cause: { code: 'no-file' },
      refusal: 'file',
    });
  });
});

describe('a repo whose family is not read', () => {
  it('can be chosen a family for when its header is no family’s, and is pending while a header is not read', () => {
    const chosen = viewOf([{ path: 'mystery.safetensors', gib: 4, shapes: 'unknown' }]);
    expect(chosen).toMatchObject({ state: 'choose', runnable: 0 });
    expect(chosen.main?.reason).toBe(reasonOf('unread').text);
    expect(viewOf([{ path: 'later.safetensors', gib: 4 }])).toMatchObject({ state: 'pending' });
  });
});
