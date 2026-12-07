import { describe, expect, it } from 'vitest';

import { familyChoices, localFacts } from './local-view.ts';

import type { DiffusionLocal } from '@onart/contracts';

const refused = (refusal: DiffusionLocal['refusal']): DiffusionLocal => ({
  file: 'part.safetensors',
  folder: 'diffusion_models',
  familyFrom: 'none',
  candidates: [],
  ...(refusal === undefined ? {} : { refusal }),
});

describe('a model file of his own that is no model', () => {
  it('has no family to say and none to choose when it is a part of a model or a layout the engine does not read', () => {
    for (const refusal of ['part', 'format'] as const) {
      expect(localFacts(refused(refusal), false).hasFamily).toBe(false);
      expect(familyChoices(refused(refusal))).toBeNull();
    }
    expect(localFacts(refused(undefined), false).hasFamily).toBe(true);
  });
});
