import { describe, expect, it } from 'vitest';

import { TemplateEntrySchema } from '../../packages/contracts/src/index.ts';
import { seededEntry } from './testing.ts';
import { placeholdersOf, validationJobs } from './validate.ts';

const entry = (id: string) => TemplateEntrySchema.parse(seededEntry(id));

describe('validate', () => {
  it('writes a placeholder for every variant of every role, in the role folder', () => {
    expect(placeholdersOf(entry('z-image-turbo')).sort()).toEqual([
      'diffusion_models/z_image_turbo_bf16.safetensors',
      'diffusion_models/z_image_turbo_int8_convrot.safetensors',
      'text_encoders/qwen_3_4b.safetensors',
      'text_encoders/qwen_3_4b_fp8_mixed.safetensors',
      'vae/ae.safetensors',
    ]);
    expect(placeholdersOf(entry('sdxl-base'))).toEqual(['checkpoints/sd_xl_base_1.0.safetensors']);
  });

  it('validates the default job, then each non-default variant swapped in alone', () => {
    expect(validationJobs(entry('z-image-turbo'))).toEqual([
      { label: 'default', chosen: {} },
      { label: 'diffusion/int8_convrot', chosen: { diffusion: 'int8_convrot' } },
      { label: 'textEncoder/fp8_mixed', chosen: { textEncoder: 'fp8_mixed' } },
    ]);
    expect(validationJobs(entry('flux1-schnell'))).toEqual([{ label: 'default', chosen: {} }]);
  });
});
