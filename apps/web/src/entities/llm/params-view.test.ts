import { LLM_PROFILE_IDS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { contextOfK, contextSlider, contextToK, profileNote } from './params-view.ts';
import { contextWord, formatNeed, optionWord } from './size.ts';

describe('profileNote', () => {
  it('names a family of its own for every profile of the contract, and "general" for the general one', () => {
    const { params } = w().web.entities.llm;
    const families = LLM_PROFILE_IDS.filter((id) => id !== 'general').map(profileNote);
    expect(profileNote('general')).toBe(params.recommendedGeneral);
    expect(families).not.toContain(params.recommendedGeneral);
    expect(families).not.toContain(params.recommendedFor(''));
    expect(new Set(families).size).toBe(families.length);
  });
});

describe('the context slider', () => {
  it('rests on the sizes the model offers, and reads a stop back as a context', () => {
    const offered = [4096, 8192, 16_384, 32_768, 65_536, 131_072];
    const slider = contextSlider(offered);

    expect(slider.stops.map((stop) => contextOfK(stop, offered))).toEqual(offered);
    expect(slider.spec).toMatchObject({ min: 4, max: 128 });
    expect(contextToK(16_384)).toBe(16);
    expect(contextOfK(12, offered)).toBeNull();
    expect(contextOfK(256, offered)).toBeNull();
  });
});

describe('sizes and words', () => {
  it('writes the memory a model asks for in GB of VRAM', () => {
    expect(formatNeed(4500)).toBe('≈ 4,4GB VRAM');
  });

  it("writes the contexts: the model's limit in thousands, the options in kibi", () => {
    expect(contextWord(262_144)).toBe('262k');
    expect(optionWord(8192)).toBe('8k');
    expect(optionWord(32_768)).toBe('32k');
  });
});
