import { describe, expect, it } from 'vitest';

import { addTriggerWords, recommendedApplied, recommendedProfile } from './lora-recommended.ts';

import type { LoraRecommendation } from './lora-recommended.ts';
import type { ModelInfo } from './model-info.ts';

const INFO = {
  steps: { min: 1, max: 40 },
  cfg: { min: 1, max: 8, step: 0.5 },
  samplers: ['euler', 'dpmpp_2m'],
  schedulers: ['simple'],
  limits: { minSide: 256, maxSide: 2048 },
  profiles: [{ name: 'standard', cfg: 1, cfgWithNegative: 3, default: true }],
} as unknown as ModelInfo;

const stated = <T>(value: T) => ({ value, source: 'readme' as const });

const rec = (name: string, own: Partial<LoraRecommendation> = {}): LoraRecommendation => ({
  name,
  triggerWords: [],
  triggerSource: null,
  ...own,
});

describe('recommendedProfile', () => {
  it('gives each LoRA its own strength and sets what every stating LoRA agrees on', () => {
    const result = recommendedProfile(
      [
        rec('a', {
          strength: stated(0.8),
          steps: stated(8),
          cfg: stated(1),
          sampler: stated('Euler'),
        }),
        rec('b', { strength: stated(0.5), steps: stated(8) }),
        rec('c'),
      ],
      INFO,
    );

    expect(result).toMatchObject({
      loras: [
        { name: 'a', strength: 0.8 },
        { name: 'b', strength: 0.5 },
      ],
      steps: 8,
      cfg: 1,
      cfgWithNegative: 3,
      sampler: 'euler',
      conflicts: [],
      empty: false,
    });
  });

  it('sets neither value and names the setting when two LoRAs state different ones', () => {
    const result = recommendedProfile(
      [rec('a', { steps: stated(8) }), rec('b', { steps: stated(25), cfg: stated(4) })],
      INFO,
    );

    expect(result).not.toHaveProperty('steps');
    expect(result).toMatchObject({ cfg: 4, cfgWithNegative: 4, conflicts: ['steps'] });
  });

  it('leaves out what the model cannot take: steps out of range, a sampler it lacks; and fits the size', () => {
    const result = recommendedProfile(
      [rec('a', { steps: stated(99), sampler: stated('heun'), longSide: stated(4096) })],
      INFO,
    );

    expect(result).toMatchObject({ longSide: 2048, conflicts: [], empty: false });
    expect(result).not.toHaveProperty('steps');
    expect(result).not.toHaveProperty('sampler');
  });

  it('is empty when nothing states anything', () => {
    expect(recommendedProfile([rec('a'), rec('b')], INFO)).toMatchObject({
      empty: true,
      loras: [],
    });
  });
});

describe('addTriggerWords', () => {
  it('adds the words the prompt does not hold at its end, once, and matches whole words in any letter case', () => {
    expect(addTriggerWords('a fox', ['inkstyle', 'ink'])).toEqual({
      text: 'a fox, inkstyle, ink',
      added: ['inkstyle', 'ink'],
    });
    // a word inside another word is not the word; the same word in another case is
    expect(addTriggerWords('I think of INKSTYLE', ['ink', 'inkstyle'])).toEqual({
      text: 'I think of INKSTYLE, ink',
      added: ['ink'],
    });
    // a phrase with characters a pattern reads as syntax, and nothing to add leaves the prompt as it was
    expect(addTriggerWords('in (ink) style ', ['(ink) style'])).toEqual({
      text: 'in (ink) style ',
      added: [],
    });
    expect(addTriggerWords('', ['ink']).text).toBe('ink');
  });
});

describe('recommendedApplied', () => {
  it('sets the stated cfg for the negative prompt’s state, and the profile’s own for what is not stated', () => {
    const info = {
      ...INFO,
      supports: { loras: true },
    } as unknown as ModelInfo;
    const base = { name: 'standard', steps: 20, cfg: 1, cfgWithNegative: 3, longSide: 1024 };
    const recommended = recommendedProfile([rec('a', { cfg: stated(1), steps: stated(8) })], info);

    expect(recommendedApplied(recommended, base as never, info, true)).toMatchObject({
      steps: 8,
      cfg: 3,
    });
    expect(recommendedApplied(recommended, base as never, info, false)).toMatchObject({
      steps: 8,
      cfg: 1,
    });
    expect(
      recommendedApplied(recommendedProfile([rec('a')], info), base as never, info, false),
    ).toEqual({ steps: 20, cfg: 1 });
  });
});
