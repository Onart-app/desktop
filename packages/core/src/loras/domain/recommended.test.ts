import { describe, expect, it } from 'vitest';

import { headerRecommended } from './recommended.ts';

describe('headerRecommended', () => {
  it('carries recommended_strength with its key', () => {
    expect(headerRecommended({ format: 'pt', recommended_strength: ' 0.8 ' })).toEqual({
      strength: { value: 0.8, line: 'recommended_strength: 0.8' },
    });
  });

  it('takes steps only as an inference value of a header with no training record', () => {
    expect(headerRecommended({ steps: '8' }).steps?.value).toBe(8);
    expect(headerRecommended({ steps: '3000' })).toEqual({});
    expect(headerRecommended({ steps: '8', ss_max_train_steps: '3000' })).toEqual({});
  });

  it('never reads a training record or a training size as a recommendation', () => {
    expect(
      headerRecommended({
        ss_guidance_scale: '1.0',
        ss_clip_skip: '2',
        'modelspec.resolution': '1024x1024',
        max_pixels: '1048576',
        recommended_strength: 'strong',
      }),
    ).toEqual({});
  });
});
