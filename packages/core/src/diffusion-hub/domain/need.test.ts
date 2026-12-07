import { ManifestSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { catalogManifest } from '../testing/index.ts';
import { DEFAULT_ACTIVATION_MB, diffusionNeedMb, roleKind } from './need.ts';

import type { CatalogSpec } from '../testing/index.ts';
import type { Manifest } from '@onart/contracts';

const MIB = 1024 * 1024;
const need = (spec: Omit<CatalogSpec, 'id'>, chosen: Record<string, string> = {}, cpu = false) =>
  diffusionNeedMb(
    catalogManifest({ id: 'm', ...spec }),
    chosen,
    cpu ? { textEncoder: 'cpu' } : undefined,
  );

describe('diffusionNeedMb: the largest stage ComfyUI loads one at a time', () => {
  it.each([
    [
      'the diffusion stage: weights + 1536 (the default allowance)',
      { variants: [{ id: 'bf16', mib: 4096 }] },
      5632,
    ],
    ['the diffusion stage with the manifest allowance', { activationMb: 2048 }, 6144],
    [
      'the encoders, when they are the biggest: all together + 512',
      { encoderMib: 6000, variants: [{ id: 'bf16', mib: 100 }] },
      6512,
    ],
    [
      'the VAE, when it is the biggest: weights + 1024',
      { vaeMib: 5000, encoderMib: 10, variants: [{ id: 'bf16', mib: 10 }] },
      6024,
    ],
    ['a model with no encoder and no VAE role', { encoderMib: 0, vaeMib: 0 }, 5632],
    ['a model with only a diffusion file', { encoderMib: 0, vaeMib: 0, activationMb: 1 }, 4097],
  ] as const)('%s', (_name, spec, expected) => {
    expect(need(spec)).toBe(expected);
  });

  it('is the sum of nothing else: the stages do not add up', () => {
    // 4096 + 1024 + 256 MiB of files would be 5376 + allowances if summed; the stage maths gives the largest only
    expect(need({})).toBeLessThan(4096 + 1024 + 256 + DEFAULT_ACTIVATION_MB);
  });

  it('rounds the bytes of a stage up to a whole MiB, never down', () => {
    const sized = (bytes: number): Manifest => {
      const json = structuredClone(
        catalogManifest({ id: 'm', encoderMib: 0, vaeMib: 0, activationMb: 100 }),
      ) as unknown as { sources: { diffusion: { variants: { bytes: number }[] } } };
      for (const variant of json.sources.diffusion.variants) {
        variant.bytes = bytes;
      }
      return ManifestSchema.parse(json);
    };
    expect(diffusionNeedMb(sized(4096 * MIB + 1), {})).toBe(4097 + 100);
    expect(diffusionNeedMb(sized(4096 * MIB), {})).toBe(4096 + 100);
  });

  it('counts the encoder as 0 when the job places it on the CPU, and still counts the others', () => {
    const spec = { encoderMib: 6000, cpuEncoder: true, variants: [{ id: 'bf16', mib: 100 }] };
    expect(need(spec)).toBe(6512);
    expect(need(spec, {}, true)).toBe(Math.max(100 + 1536, 256 + 1024));
  });

  it('keeps the encoder on the GPU when the placement says gpu', () => {
    const manifest = catalogManifest({ id: 'm', encoderMib: 6000, cpuEncoder: true });
    expect(diffusionNeedMb(manifest, {}, { textEncoder: 'gpu' })).toBe(6512);
  });

  it('weighs the variant chosen for a role, the default when none, and the default for a stale id', () => {
    const spec = {
      variants: [
        { id: 'bf16', mib: 8000 },
        { id: 'fp8', mib: 4000 },
      ],
      encoderMib: 10,
      vaeMib: 10,
    };
    expect(need(spec)).toBe(8000 + 1536);
    expect(need(spec, { diffusion: 'fp8' })).toBe(4000 + 1536);
    expect(need(spec, { diffusion: 'gone' })).toBe(8000 + 1536);
  });

  it('treats a checkpoint as one stage of file + allowance', () => {
    const manifest = ManifestSchema.parse({
      ...structuredClone(catalogManifest({ id: 'm', encoderMib: 0, vaeMib: 0 })),
      catalog: {
        ...catalogManifest({ id: 'm' }).catalog,
        roles: { diffusion: 'checkpoint' },
      },
    });
    expect(diffusionNeedMb(manifest, {})).toBe(4096 + DEFAULT_ACTIVATION_MB);
  });

  it('needs nothing for a model with no files', () => {
    expect(diffusionNeedMb({ catalog: undefined, sources: undefined }, {})).toBe(0);
  });
});

describe('roleKind', () => {
  it('knows the common roles by name and reads the rest from catalog.roles', () => {
    const manifest = catalogManifest({ id: 'm' });
    expect(roleKind(manifest, 'diffusion')).toBe('diffusion');
    expect(roleKind(manifest, 'textEncoder')).toBe('encoder');
    expect(roleKind(manifest, 'vae')).toBe('vae');
    const withRoles = { catalog: { ...manifest.catalog, roles: { clip_l: 'encoder' } } } as Pick<
      Manifest,
      'catalog'
    >;
    expect(roleKind(withRoles, 'clip_l')).toBe('encoder');
  });

  it('refuses a role that has no kind', () => {
    expect(() => roleKind(catalogManifest({ id: 'm' }), 'clip_l')).toThrow('clip_l');
  });
});
