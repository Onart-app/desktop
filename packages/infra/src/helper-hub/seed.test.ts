import { describe, expect, it } from 'vitest';

import { HELPER_SEED } from './seed.ts';

describe('the helper seed', () => {
  it('crowns FeyNobg for the cut-out kind and keeps InSPyReNet base listed as advised, the upscaler crown staying Remacri', () => {
    const crowned = (kind: string) =>
      HELPER_SEED.filter((entry) => entry.kind === kind && entry.crown === true).map(
        (entry) => entry.name,
      );
    const inspyrenet = HELPER_SEED.find((entry) => entry.name === 'InSPyReNet base');

    expect(crowned('cutout')).toEqual(['FeyNobg']);
    expect(crowned('upscaler')).toEqual(['Remacri']);
    expect(inspyrenet).toMatchObject({ kind: 'cutout', advised: true });
    expect(inspyrenet?.crown).toBeUndefined();
  });
});
