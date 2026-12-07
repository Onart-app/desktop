import { describe, expect, it } from 'vitest';

import { baseOf, familiesOf } from '../domain/bases.ts';
import { baseModelsOf } from './bases.ts';

import type { SearchHit } from '../domain/bases.ts';

describe('the base of a model family', () => {
  const hits: SearchHit[] = [
    { id: 'Comfy-Org/Flux-2-Dev', downloads: 1_000_000 },
    { id: 'unsloth/FLUX.2-dev', downloads: 60_000 },
    { id: 'black-forest-labs/FLUX.2-dev-NVFP4', downloads: 30_000 },
    { id: 'black-forest-labs/FLUX.2-dev', downloads: 290_000 },
    { id: 'someone/FLUX.2-dev', downloads: 12 },
  ];

  it('is the most downloaded repo named like the family, never a repack or a derived copy, and nothing when none is left', () => {
    expect(baseOf('FLUX.2 Dev', hits)).toBe('black-forest-labs/FLUX.2-dev');
    expect(baseOf('FLUX.2 Klein', hits)).toBeUndefined();
    expect(baseOf('FLUX.2 Dev', hits.slice(0, 3))).toBeUndefined();
  });

  it('searches by the most specific names of the index row', () => {
    expect(familiesOf(['FLUX', 'FLUX.1 Krea'])).toEqual(['FLUX.1 Krea']);
    expect(familiesOf(['SD3.5', 'Stability'])).toEqual(['SD3.5', 'Stability']);
    expect(familiesOf(undefined)).toEqual([]);
  });
});

describe('baseModelsOf', () => {
  const asked: string[] = [];
  const deps = (corrections: Record<string, string[]> = {}) => ({
    search: (family: string) => {
      asked.push(family);
      return Promise.resolve([{ id: `maker/${family}`, downloads: 10 }]);
    },
    corrections,
  });

  it('takes a correction first (the template before the family), then the stored answer, and searches only without either', async () => {
    asked.length = 0;
    const row = { name: 'tpl', models: ['Fam'] };
    expect(await baseModelsOf(deps({ Fam: ['a/b'], tpl: ['c/d'] }), row)).toEqual(['c/d']);
    expect(await baseModelsOf(deps({ Fam: [] }), row)).toBeUndefined();
    expect(await baseModelsOf(deps(), row, ['stored/one'])).toEqual(['stored/one']);
    expect(asked).toEqual([]);
    expect(await baseModelsOf(deps(), row)).toEqual(['maker/Fam']);
    expect(asked).toEqual(['Fam']);
  });

  it('lets a failed search reject, so a build stores nothing on a guess', async () => {
    await expect(
      baseModelsOf(
        { search: () => Promise.reject(new Error('offline')), corrections: {} },
        { name: 'tpl', models: ['Fam'] },
      ),
    ).rejects.toThrow('offline');
  });
});
