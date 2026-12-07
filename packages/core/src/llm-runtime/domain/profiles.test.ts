import { LLM_SAMPLING_DEFAULTS, LLM_SAMPLING_RANGES } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  effectiveParams,
  LLM_PROFILES,
  profileById,
  profileOf,
  recommendedParams,
  resolveSampling,
} from './profiles.ts';

describe('profileOf', () => {
  it('puts each architecture into its profile, and an unknown or absent one into the general profile', () => {
    for (const [architecture, id] of [
      ['qwen35', 'qwen35'],
      ['qwen3', 'qwen35'],
      ['qwen3vl', 'qwen35'],
      ['gemma4', 'gemma4'],
      ['gemma3', 'gemma4'],
      ['gemma3n', 'gemma4'],
      ['mistral3', 'ministral3'],
      ['mistral', 'ministral3'],
      ['QWEN35', 'qwen35'],
      ['llama', 'general'],
      ['clip', 'general'],
      [undefined, 'general'],
    ] as const) {
      expect(profileOf(architecture).id, String(architecture)).toBe(id);
    }
  });

  it('has one profile per id and none claims an architecture twice', () => {
    const ids = LLM_PROFILES.map((profile) => profile.id);
    expect(new Set(ids).size).toBe(ids.length);
    const architectures = LLM_PROFILES.flatMap((profile) => profile.architectures);
    expect(new Set(architectures).size).toBe(architectures.length);
    expect(profileById('gemma4').id).toBe('gemma4');
  });
});

describe('recommendedParams: the spec table, a «—» cell filled from llama.cpp', () => {
  it('Загальні: only the temperature is named', () => {
    expect(recommendedParams(profileById('general'))).toEqual({
      context: 8192,
      temperature: 0.7,
      ...LLM_SAMPLING_DEFAULTS,
    });
  });

  it('keeps every value inside the contract slider ranges, on the contract steps', () => {
    for (const profile of LLM_PROFILES) {
      const params = recommendedParams(profile);
      for (const key of Object.keys(LLM_SAMPLING_RANGES) as (keyof typeof LLM_SAMPLING_RANGES)[]) {
        const { min, max, step } = LLM_SAMPLING_RANGES[key];
        expect(params[key]).toBeGreaterThanOrEqual(min);
        expect(params[key]).toBeLessThanOrEqual(max);
        // a whole number of steps from the minimum, within float error
        const steps = (params[key] - min) / step;
        expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-9);
      }
    }
  });
});

describe('resolveSampling', () => {
  const qwen = profileById('qwen35').sampling;
  const general = profileById('general').sampling;

  it('sends the profile’s named cells and no more', () => {
    expect(resolveSampling(qwen).send).toEqual(qwen);
    expect(resolveSampling(general).send).toEqual({ temperature: 0.7 });
    expect(resolveSampling(profileById('ministral3').sampling).send).not.toHaveProperty('topK');
  });

  it('lets the model’s overrides win field by field, and sends a «—» cell once it is overridden', () => {
    const resolved = resolveSampling(general, { temperature: 0.2, topK: 10 });
    expect(resolved.send).toEqual({ temperature: 0.2, topK: 10 });
    expect(resolved.params).toEqual({ ...LLM_SAMPLING_DEFAULTS, temperature: 0.2, topK: 10 });
  });

  it('lets the request win over the model, and ignores the model’s context', () => {
    const resolved = resolveSampling(
      qwen,
      { context: 4096, topP: 0.5 },
      { topP: 0.6, temperature: 0.1 },
    );
    expect(resolved.send).toEqual({ ...qwen, topP: 0.6, temperature: 0.1 });
    expect(resolved.params.topP).toBe(0.6);
  });

  it('treats an override equal to the recommendation as an override (it is sent either way)', () => {
    expect(resolveSampling(qwen, { topP: 0.8 }).send).toEqual(qwen);
  });
});

describe('effectiveParams', () => {
  it('is the recommendation without overrides', () => {
    const profile = profileById('gemma4');
    expect(effectiveParams(profile)).toEqual(recommendedParams(profile));
    expect(effectiveParams(profile, {})).toEqual(recommendedParams(profile));
  });

  it('puts the user’s context and sampling over the profile', () => {
    expect(effectiveParams(profileById('qwen35'), { context: 16_384, minP: 0.1 })).toEqual({
      context: 16_384,
      temperature: 0.7,
      topP: 0.8,
      topK: 20,
      minP: 0.1,
      presencePenalty: 1.0,
    });
  });
});
