import { describe, expect, it } from 'vitest';

import { loraFields } from './fields.ts';
import { civitaiMissing, loraSources } from './sources.ts';

describe('the sources of the «LoRA» choice', () => {
  it('offers Civitai only where the model’s list draws on it', () => {
    expect(loraSources(['huggingface', 'civitai'])).toEqual(['huggingface', 'civitai', 'local']);
    expect(loraSources(['huggingface'])).toEqual(['huggingface', 'local']);
    expect(loraSources(undefined)).toEqual(['huggingface', 'local']);
    // a stored pick the list does not draw on stays, so the head shows it
    expect(loraSources(['huggingface'], ['civitai'])).toEqual(['huggingface', 'local', 'civitai']);
  });

  it('calls a list empty for want of a source only when Civitai alone is chosen and the answer lacks it', () => {
    const fields = loraFields(false);
    expect(civitaiMissing(fields, { provider: ['civitai'] }, ['huggingface'])).toBe(true);
    expect(civitaiMissing(fields, { provider: ['civitai'] }, ['huggingface', 'civitai'])).toBe(
      false,
    );
    expect(civitaiMissing(fields, { provider: ['civitai'] }, undefined)).toBe(false);
    expect(civitaiMissing(fields, {}, ['huggingface'])).toBe(false);
  });
});
