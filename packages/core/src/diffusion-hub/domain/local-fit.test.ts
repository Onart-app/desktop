import { describe, expect, it } from 'vitest';

import { catalogManifest, plainManifest } from '../testing/index.ts';
import { localModelFits } from './local-fit.ts';

import type { CatalogSpec } from '../testing/index.ts';

/** A 12 GiB card with 64 GiB of RAM: B = 10752 MiB for the GPU, R = 32768 MiB of spill room. */
const PC = { gpuTotalMb: 12_288, ramTotalMb: 65_536 };

/** A model whose weights stage is `mib + 100` MiB (the encoder and the VAE are small enough to never decide). */
const model = (
  id: string,
  variants: NonNullable<CatalogSpec['variants']> = [{ id: 'bf16', mib: 4096 }],
) => catalogManifest({ id, variants, activationMb: 100, encoderMib: 10, vaeMib: 10 });

describe('localModelFits', () => {
  const layered = model('layered', [
    { id: 'bf16', mib: 24_000 },
    { id: 'fp8', mib: 12_000 },
    { id: 'q4', mib: 6000 },
    { id: 'nf4', mib: 3000, origin: 'community' },
  ]);

  it('takes the largest official variant that fits the GPU, never a community one', () => {
    expect(localModelFits([layered], PC)).toEqual([
      { model: 'layered', variant: 'q4', fit: 'full' },
    ]);
    expect(localModelFits([layered], { ...PC, gpuTotalMb: 24_576 })).toEqual([
      { model: 'layered', variant: 'fp8', fit: 'full' },
    ]);
  });

  it('names the variant the pick gives this PC: the manifest’s default when none fits the GPU, judged with RAM’s help', () => {
    const spilling = model('spilling', [
      { id: 'bf16', mib: 40_000 },
      { id: 'fp8', mib: 20_000 },
    ]);
    const giant = model('giant', [
      { id: 'bf16', mib: 90_000 },
      { id: 'fp8', mib: 80_000 },
    ]);

    expect(localModelFits([spilling, giant], PC)).toEqual([
      { model: 'spilling', variant: 'bf16', fit: 'partial' },
      { model: 'giant', variant: 'bf16', fit: 'none' },
    ]);
    expect(localModelFits([spilling], { ...PC, ramTotalMb: null })).toEqual([
      { model: 'spilling', variant: 'bf16', fit: 'none' },
    ]);
  });

  it('names what loads: a hand adapter is fitted to the GPU like a catalog entry', () => {
    const hand = catalogManifest({
      id: 'hand',
      source: 'adapter',
      variants: [
        { id: 'bf16', mib: 24_000 },
        { id: 'q4', mib: 6000 },
      ],
    });

    expect(localModelFits([hand], PC)).toMatchObject([{ variant: 'q4', fit: 'full' }]);
  });

  it('judges nothing without a GPU budget: each model’s default stands, unknown', () => {
    expect(localModelFits([layered], { gpuTotalMb: null, ramTotalMb: 65_536 })).toEqual([
      { model: 'layered', variant: 'bf16', fit: 'unknown' },
    ]);
  });

  it('names and judges the variants the caller says a job loads, not the fit pick', () => {
    const loads = (id: string) => (manifest: { id: string }) =>
      manifest.id === 'layered' ? { diffusion: id } : {};

    expect(localModelFits([layered], PC, loads('fp8'))).toEqual([
      { model: 'layered', variant: 'fp8', fit: 'partial' },
    ]);
    expect(localModelFits([layered], PC, loads('q4'))).toEqual([
      { model: 'layered', variant: 'q4', fit: 'full' },
    ]);
  });

  it('keeps the manifests’ order and leaves out what is not a row of the catalog', () => {
    const fits = localModelFits([model('a'), plainManifest({ id: 'plain' }), model('b')], PC);
    expect(fits.map((fit) => fit.model)).toEqual(['a', 'b']);
  });
});
