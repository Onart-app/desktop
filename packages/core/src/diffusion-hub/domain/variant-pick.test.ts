import { isUrlVariant } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { catalogManifest } from '../testing/index.ts';
import { fitDefaultVariants } from './variant-pick.ts';

import type { CatalogSpec } from '../testing/index.ts';

/** B = 12288 - 1536 = 10752 MiB: a variant is green when its need is at most that. */
const GPU = 12_288;
const pick = (spec: Omit<CatalogSpec, 'id'>, budget: number | null = GPU) =>
  fitDefaultVariants(catalogManifest({ id: 'm', encoderMib: 10, vaeMib: 10, ...spec }), budget);

describe('fitDefaultVariants', () => {
  const variants = [
    { id: 'bf16', mib: 20_000 },
    { id: 'fp8', mib: 9000 },
    { id: 'q4', mib: 6000 },
    { id: 'nf4', mib: 5000, origin: 'community' as const },
  ];

  it('keeps the default when it is green', () => {
    const small = [
      { id: 'bf16', mib: 6000 },
      { id: 'fp8', mib: 3000 },
    ];
    expect(pick({ variants: small })).toEqual({ diffusion: 'bf16' });
  });

  it('takes the largest official variant that is green when the default is not', () => {
    expect(pick({ variants })).toEqual({ diffusion: 'fp8' });
  });

  it('never takes a community variant, even the only green one', () => {
    const onlyCommunity = [
      { id: 'bf16', mib: 20_000 },
      { id: 'nf4', mib: 5000, origin: 'community' as const },
    ];
    expect(pick({ variants: onlyCommunity })).toEqual({ diffusion: 'bf16' });
  });

  it('falls back to the default when no variant is green', () => {
    const huge = [
      { id: 'bf16', mib: 20_000 },
      { id: 'fp8', mib: 12_000 },
    ];
    expect(pick({ variants: huge })).toEqual({ diffusion: 'bf16' });
  });

  it('keeps every default when no GPU reading has ever been good', () => {
    expect(pick({ variants }, null)).toEqual({ diffusion: 'bf16' });
  });

  it('never takes a file whose capability floor the card is below, whatever its size', () => {
    const manifest = catalogManifest({
      id: 'm',
      encoderMib: 10,
      vaeMib: 10,
      variants: [
        { id: 'nvfp4', mib: 3000 },
        { id: 'fp8', mib: 9000 },
      ],
    });
    const role = manifest.sources?.diffusion;
    if (role === undefined) {
      throw new Error('no diffusion role');
    }
    const needs = {
      ...manifest,
      sources: {
        ...manifest.sources,
        diffusion: {
          ...role,
          default: 'nvfp4',
          variants: role.variants.map((one) =>
            one.id === 'nvfp4' ? { ...one, minComputeCap: 10 } : one,
          ),
        },
      },
    };
    expect(fitDefaultVariants(needs, GPU, undefined, 8.6)).toEqual({ diffusion: 'fp8' });
    expect(fitDefaultVariants(needs, GPU, undefined, 12)).toEqual({ diffusion: 'nvfp4' });
    expect(fitDefaultVariants(needs, GPU, undefined, null)).toEqual({ diffusion: 'nvfp4' });
  });

  it('takes no file with a floor in place of the default while the card is unread, so the read moves nothing', () => {
    const manifest = catalogManifest({
      id: 'm',
      encoderMib: 10,
      vaeMib: 10,
      variants: [
        { id: 'bf16', mib: GPU * 2 },
        { id: 'nvfp4', mib: 3000 },
      ],
    });
    const role = manifest.sources?.diffusion;
    if (role === undefined) {
      throw new Error('no diffusion role');
    }
    const needs = {
      ...manifest,
      sources: {
        ...manifest.sources,
        diffusion: {
          ...role,
          variants: role.variants.map((one) =>
            one.id === 'nvfp4' ? { ...one, minComputeCap: 10 } : one,
          ),
        },
      },
    };
    expect(fitDefaultVariants(needs, GPU, undefined, null)).toEqual({ diffusion: 'bf16' });
    expect(fitDefaultVariants(needs, GPU, undefined, 8.6)).toEqual({ diffusion: 'bf16' });
  });

  describe('with the files on disk', () => {
    const small = [
      { id: 'bf16', mib: 6000 },
      { id: 'fp8', mib: 3000 },
      { id: 'q4', mib: 2000 },
    ];
    const withDisk = (onDisk: readonly string[], budget: number | null = GPU) =>
      fitDefaultVariants(
        catalogManifest({ id: 'm', encoderMib: 10, vaeMib: 10, variants: small }),
        budget,
        (_role, variant) => onDisk.includes(variant),
      );

    it('keeps the one other variant that is whole on disk when the fitted one is not', () => {
      // a bigger card turned the pick to bf16, but the model was installed as fp8
      expect(withDisk(['fp8'])).toEqual({ diffusion: 'fp8' });
      expect(withDisk(['fp8'], null)).toEqual({ diffusion: 'fp8' });
    });

    it('keeps the fitted variant when its file is on disk, whatever else is', () => {
      expect(withDisk(['bf16', 'fp8'])).toEqual({ diffusion: 'bf16' });
    });

    it('keeps the fitted variant, the one to download, when no variant is on disk', () => {
      expect(withDisk([])).toEqual({ diffusion: 'bf16' });
    });

    it('keeps the largest whole variant that fits when several are on disk, so a further download leaves the model installed', () => {
      expect(withDisk(['fp8', 'q4'])).toEqual({ diffusion: 'fp8' });
    });
  });

  it('judges with rounded-up MiB: 10750 + 1 MiB is green, 10750 + 4 MiB exceeds B = 10752', () => {
    const edge = [
      { id: 'bf16', mib: 4 },
      { id: 'fp8', mib: 1 },
    ];
    expect(pick({ variants: edge, activationMb: 10_750, encoderMib: 0, vaeMib: 0 })).toEqual({
      diffusion: 'fp8',
    });
  });

  it('weighs the other stages at their defaults: a huge encoder makes no diffusion variant green', () => {
    const wide = [
      { id: 'bf16', mib: 20_000 },
      { id: 'fp8', mib: 9000 },
    ];
    expect(pick({ variants: wide, encoderMib: 11_000 })).toEqual({ diffusion: 'bf16' });
  });

  it('picks for the diffusion role only', () => {
    expect(Object.keys(pick({ variants }))).toEqual(['diffusion']);
  });

  it('moves another role off a default the card cannot run, and only then', () => {
    const manifest = catalogManifest({ id: 'm', encoderMib: 10, vaeMib: 10, variants });
    const sources = manifest.sources ?? {};
    const role = Object.keys(sources).find((one) => one !== 'diffusion' && one !== 'vae');
    const encoder = role === undefined ? undefined : sources[role];
    const own = encoder?.variants.find(isUrlVariant);
    if (role === undefined || encoder === undefined || own === undefined) {
      throw new Error('no encoder role');
    }
    const needs = {
      ...manifest,
      sources: {
        ...sources,
        [role]: {
          ...encoder,
          default: 'nvfp4',
          variants: [
            { ...own, id: 'nvfp4', minComputeCap: 10 },
            { ...own, id: 'fp8', origin: 'official' as const },
          ],
        },
      },
    };
    expect(fitDefaultVariants(needs, GPU, undefined, 8.6)[role]).toBe('fp8');
    expect(fitDefaultVariants(needs, GPU, undefined, 12)[role]).toBeUndefined();
    expect(fitDefaultVariants(needs, GPU, undefined, null)[role]).toBeUndefined();
  });

  it('picks for a hand adapter as for a catalog entry', () => {
    expect(pick({ variants, source: 'adapter' })).toEqual({ diffusion: 'fp8' });
  });
});
