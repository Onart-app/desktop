import { DIFFUSION_CAUSE_CODES, DiffusionCauseSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { causeText, reasonOf } from './cause.ts';
import { bindingReason, conversionReason, graphReason } from './unbuilt.ts';

describe('reasonOf', () => {
  it('gives every code its cause and a text of its own', () => {
    const texts = new Set<string>();
    for (const code of DIFFUSION_CAUSE_CODES) {
      const { cause, text } = reasonOf(code, { part: 'encoder', label: 'FLUX' });
      expect(cause.code).toBe(code);
      expect(DiffusionCauseSchema.safeParse(cause).success).toBe(true);
      expect(causeText(cause)).toBe(text);
      texts.add(text);
    }
    expect(texts.size).toBe(DIFFUSION_CAUSE_CODES.length);
  });

  it('carries a node only for the codes that name one, and only when it reads as a class', () => {
    const engine = reasonOf('engine-update', { node: 'FluxGuidance' });
    expect(engine.cause).toEqual({ code: 'engine-update', node: 'FluxGuidance' });
    expect(engine.text).toContain('FluxGuidance');
    expect(reasonOf('engine-update').text).not.toContain(':');
    expect(reasonOf('shape', { node: 'KSampler' }).cause).toEqual({
      code: 'shape',
      node: 'KSampler',
    });
    expect(reasonOf('shape', { node: '<script>' }).cause).toEqual({ code: 'shape' });
    expect(reasonOf('gated', { node: 'KSampler' }).cause).toEqual({ code: 'gated' });
  });

  it('carries a part for a part and a label for a lookalike', () => {
    expect(reasonOf('part', { part: 'vae' }).cause).toEqual({ code: 'part', part: 'vae' });
    expect(reasonOf('part', { part: 'vae' }).text).not.toBe(
      reasonOf('part', { part: 'encoder' }).text,
    );
    const similar = reasonOf('similar', { label: 'FLUX' });
    expect(similar.cause).toEqual({ code: 'similar', label: 'FLUX' });
    expect(similar.text).toContain('FLUX');
  });
});

describe('the reasons a template gets', () => {
  it('words an unknown class as an engine to update, with the class when it reads as one', () => {
    expect(
      conversionReason([{ code: 'unknown-class', class: 'Mystery', message: '' }]).cause,
    ).toEqual({
      code: 'engine-update',
      node: 'Mystery',
    });
    expect(conversionReason([{ code: 'unknown-class', message: '' }]).cause).toEqual({
      code: 'engine-update',
    });
  });

  it('words a binding refusal by its kind, any other as a shape to teach', () => {
    expect(bindingReason([{ code: 'no-sampler', message: '' }]).cause.code).toBe('no-sampler');
    expect(bindingReason([{ code: 'two-samplers', message: '' }]).cause.code).toBe('two-samplers');
    expect(bindingReason([{ code: 'no-encoder', message: '' }]).cause.code).toBe('no-text');
    expect(bindingReason([]).cause).toEqual({ code: 'shape' });
  });

  it('says a graph with no refused node waits for the engine', () => {
    expect(graphReason({}).cause).toEqual({ code: 'engine-update' });
  });
});
