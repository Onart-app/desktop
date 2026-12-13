import { describe, expect, it } from 'vitest';

import { catalogManifest, plainManifest } from '../testing/index.ts';
import { catalogRow, isCatalogManifest, modelFilesSummary, unbuiltRow } from './catalog-row.ts';

import type { FilePresence, MemoryBudget } from './catalog-row.ts';
import type { CatalogSpec } from '../testing/index.ts';

const MIB = 1024 * 1024;
/** B = 10752 MiB, R = 32768 MiB: green up to 10752, yellow up to 43520, red beyond. */
const PC: MemoryBudget = { gpuTotalMb: 12_288, ramTotalMb: 65_536 };

const row = (
  spec: Partial<CatalogSpec> = {},
  files: FilePresence[] = [],
  budget: MemoryBudget = PC,
  chosen: Record<string, string> = {},
) => catalogRow(catalogManifest({ id: 'm', ...spec }), files, budget, chosen);

const have = (role: string, variant: string): FilePresence => ({
  role,
  variant,
  present: true,
  queued: false,
});
const queued = (role: string, variant: string): FilePresence => ({
  role,
  variant,
  present: false,
  queued: true,
});

describe('catalogRow facts', () => {
  it('carries the manifest and the catalog block into the row', () => {
    const entry = row({
      id: 'flux-1',
      label: 'FLUX.1',
      maker: 'Black Forest Labs',
      params: '12B',
      rank: 3,
      date: '2026-07-31',
      commercial: 'restricted',
      card: 'black-forest-labs/FLUX.1-dev',
    });
    expect(entry).toMatchObject({
      id: 'flux-1',
      label: 'FLUX.1',
      maker: 'Black Forest Labs',
      params: '12B',
      modes: ['t2i'],
      license: { name: 'Test licence', commercial: 'restricted' },
      source: 'template',
      rank: 3,
      date: '2026-07-31',
      card: 'black-forest-labs/FLUX.1-dev',
    });
  });

  it('names the host the files come from as the provider: a template is no ComfyUI source', () => {
    expect(row().provider).toBe('huggingface');
    expect(unbuiltRow({ id: 't', title: 'T', reason: 'why' }, 0).provider).toBe('huggingface');
  });

  it('leaves out what the catalog block does not say, and has no thumbnail of its own', () => {
    const entry = row();
    expect(entry).not.toHaveProperty('params');
    expect(entry).not.toHaveProperty('date');
    expect(entry).not.toHaveProperty('card');
    expect(entry).not.toHaveProperty('thumb');
  });

  it('adds the sizes of the chosen set, and what of it is missing', () => {
    const entry = row({ variants: [{ id: 'bf16', mib: 100 }], encoderMib: 20, vaeMib: 3 });
    expect(entry.bytes).toBe(123 * MIB);
    expect(entry.missingBytes).toBe(123 * MIB);
    const partial = row({ variants: [{ id: 'bf16', mib: 100 }], encoderMib: 20, vaeMib: 3 }, [
      have('textEncoder', 'only'),
    ]);
    expect(partial.missingBytes).toBe(103 * MIB);
  });

  it('names the roles of the chosen files that are not here, and none for a whole set', () => {
    const manifest = catalogManifest({
      id: 'm',
      variants: [{ id: 'bf16', mib: 100 }],
      encoderMib: 20,
      vaeMib: 3,
    });
    const diffusion = have('diffusion', 'bf16');
    const encoder = have('textEncoder', 'only');
    const vae = have('vae', 'only');

    expect(modelFilesSummary(manifest, [diffusion, vae], {}).missing).toEqual(['textEncoder']);
    expect(modelFilesSummary(manifest, [], {}).missing).toEqual([
      'diffusion',
      'textEncoder',
      'vae',
    ]);
    expect(modelFilesSummary(manifest, [diffusion, encoder, vae], {})).not.toHaveProperty(
      'missing',
    );
  });

  it('weighs the variant that is chosen, not the others', () => {
    const spec = {
      variants: [
        { id: 'bf16', mib: 100 },
        { id: 'fp8', mib: 50 },
      ],
      encoderMib: 0,
      vaeMib: 0,
    };
    expect(row(spec).bytes).toBe(100 * MIB);
    const fp8 = row(spec, [have('diffusion', 'fp8')], PC, { diffusion: 'fp8' });
    expect(fp8.bytes).toBe(50 * MIB);
    expect(fp8.missingBytes).toBe(0);
    // a file of the other variant does not count for the chosen one
    expect(row(spec, [have('diffusion', 'fp8')]).missingBytes).toBe(100 * MIB);
  });
});

describe('catalogRow memory fit', () => {
  it.each([
    ['green: fits the GPU', { activationMb: 1000 }, PC, 'full'],
    ['yellow: fits the GPU and RAM together', { activationMb: 14_000 }, PC, 'partial'],
    ['red: fits neither', { activationMb: 60_000 }, PC, 'none'],
    [
      'unknown: no GPU reading',
      { activationMb: 1000 },
      { gpuTotalMb: null, ramTotalMb: 65_536 },
      'unknown',
    ],
    [
      'red without RAM: no spill room',
      { activationMb: 14_000 },
      { gpuTotalMb: 12_288, ramTotalMb: null },
      'none',
    ],
  ] as const)('%s', (_name, spec, budget, tier) => {
    const entry = row(spec, [], budget);
    expect(entry.fit).toBe(tier);
    expect(entry.needMb).toBe(4096 + spec.activationMb);
  });

  it('sits on the green side of the boundary exactly at B and flips one MiB above', () => {
    expect(row({ activationMb: 10_752 - 4096, encoderMib: 0, vaeMib: 0 }).fit).toBe('full');
    expect(row({ activationMb: 10_752 - 4096 + 1, encoderMib: 0, vaeMib: 0 }).fit).toBe('partial');
  });

  it('judges the chosen set: one model is green at FP8 and yellow at BF16', () => {
    const spec = {
      variants: [
        { id: 'bf16', mib: 14_000 },
        { id: 'fp8', mib: 7000 },
      ],
    };
    expect(row(spec).fit).toBe('partial');
    expect(row(spec, [], PC, { diffusion: 'fp8' }).fit).toBe('full');
  });
});

describe('catalogRow installed state', () => {
  const spec = { encoderMib: 20, vaeMib: 3 };

  it('is none with no file here or queued', () => {
    expect(row(spec).installed).toBe('none');
  });

  it('is partial with some of the chosen files here', () => {
    expect(row(spec, [have('textEncoder', 'only')]).installed).toBe('partial');
  });

  it('is complete with every chosen file here, whatever else is queued', () => {
    const all = [have('diffusion', 'bf16'), have('textEncoder', 'only'), have('vae', 'only')];
    expect(row(spec, all).installed).toBe('complete');
    expect(
      row(spec, [...all.slice(0, 2), have('vae', 'only'), queued('diffusion', 'fp8')]).installed,
    ).toBe('complete');
  });

  it('is downloading while a missing chosen file waits or runs, even when others are here', () => {
    expect(row(spec, [queued('diffusion', 'bf16')]).installed).toBe('downloading');
    expect(row(spec, [have('textEncoder', 'only'), queued('diffusion', 'bf16')]).installed).toBe(
      'downloading',
    );
  });

  it('ignores a queued file that is not in the chosen set', () => {
    expect(row(spec, [queued('diffusion', 'fp8')]).installed).toBe('none');
  });
});

describe('isCatalogManifest', () => {
  it('is true for a manifest with a catalog block only', () => {
    expect(isCatalogManifest(catalogManifest({ id: 'm' }))).toBe(true);
    expect(isCatalogManifest(plainManifest({ id: 'm' }))).toBe(false);
  });
});
