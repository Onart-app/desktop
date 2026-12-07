import { describe, expect, it } from 'vitest';

import {
  mergeProfileValues,
  PROFILE_NAME_MAX,
  profileCopyName,
  SavedProfileSchema,
} from './library.ts';

const AT = '2026-10-17T08:30:00.123Z';

const values = { steps: 25, cfg: 1, cfgWithNegative: 2.5 };

describe('SavedProfileSchema', () => {
  it('drops the ratio or exact size a row stored before a profile stopped holding one', () => {
    for (const aspect of ['3:4', { width: 1344, height: 768 }]) {
      const parsed = SavedProfileSchema.parse({
        id: 'prf_0123456789',
        model: 'qwen-image-2.1',
        name: 'A',
        values: { ...values, aspect },
        createdAt: AT,
      });
      expect(parsed.values).toEqual(values);
    }
  });
});

describe('profileCopyName', () => {
  it('adds the caller’s word, then the word and 2 … to the first name the model does not have', () => {
    expect(profileCopyName('Banner', [], 'copy')).toBe('Banner copy');
    expect(profileCopyName('Banner', ['Banner copy'], 'copy')).toBe('Banner copy 2');
    expect(profileCopyName('Banner', [' banner  COPY ', 'Banner copy 2'], 'copy')).toBe(
      'Banner copy 3',
    );
  });

  it('counts a copy of a copy from the original, and keeps a copy word of another language', () => {
    expect(profileCopyName('Banner copy 2', ['Banner', 'Banner copy'], 'copy')).toBe(
      'Banner copy 2',
    );
    expect(profileCopyName('Banner kopie', [], 'copy')).toBe('Banner kopie copy');
  });

  it('cuts a long name to fit the limit', () => {
    const long = 'x'.repeat(PROFILE_NAME_MAX);
    const copy = profileCopyName(long, [], 'copy');
    expect(copy.length).toBe(PROFILE_NAME_MAX);
    expect(profileCopyName(long, [copy], 'copy')).toBe(
      `${'x'.repeat(PROFILE_NAME_MAX - 7)} copy 2`,
    );
  });
});

describe('mergeProfileValues', () => {
  it('lays the given values over the profile’s and keeps the rest', () => {
    const base = { ...values, longSide: 1024, sampler: 'euler' };
    expect(mergeProfileValues(base, { steps: 30, count: 3 })).toEqual({
      ...base,
      steps: 30,
      count: 3,
    });
  });

  it('ignores a value given as undefined and does not touch the original', () => {
    const base = { ...values, longSide: 1024 };
    expect(mergeProfileValues(base, { steps: undefined, longSide: undefined })).toEqual(base);
    mergeProfileValues(base, { steps: 99 });
    expect(base.steps).toBe(25);
  });
});
