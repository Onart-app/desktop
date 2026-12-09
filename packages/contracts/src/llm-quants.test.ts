import { describe, expect, it } from 'vitest';

import { chosenQuantOf, llmModelKeyOf, storedQuantOf, successorOf } from './llm-quants.ts';

import type { QuantFile } from './llm-quants.ts';

const REPO = 'unsloth/Qwen3.5-4B-GGUF';
const origin = { repo: REPO, revision: 'a'.repeat(40), url: 'https://huggingface.co/x' };
const quant = (id: string, bytes: number, fit: QuantFile['fit'] = 'full'): QuantFile => ({
  id,
  bytes,
  fit,
  origin,
});

const Q8 = quant('q8', 800, 'partial');
const Q6 = quant('q6', 600);
const Q4 = quant('q4', 400);
const Q3 = quant('q3', 300);

describe('the quant a model runs', () => {
  it('is the assistant’s file, else the stored pick, else the largest full fit, else the smallest', () => {
    // the assistant's file was set alone (the command line, an agent) over an older pick: what runs is shown
    expect(chosenQuantOf([Q8, Q6, Q4], 'q4', 'q6')?.id).toBe('q6');
    expect(chosenQuantOf([Q8, Q6, Q4], 'q4', 'other-model')?.id).toBe('q4');
    expect(chosenQuantOf([Q8, Q6, Q4], 'gone', 'q4')?.id).toBe('q4');
    expect(chosenQuantOf([Q8, Q6, Q4], undefined, 'other-model')?.id).toBe('q6');
    expect(chosenQuantOf([Q8, quant('q7', 700, 'none')], undefined, undefined)?.id).toBe('q7');
    expect(chosenQuantOf<QuantFile>([], 'q4', 'q4')).toBeUndefined();
  });

  it('stores a pick only when it departs from the studio’s own pick, never from the assistant’s file', () => {
    expect(storedQuantOf([Q8, Q6, Q4], 'q6')).toBeUndefined();
    expect(storedQuantOf([Q8, Q6, Q4], 'q4')).toBe('q4');
  });

  it('keeps a pick of the assistant’s model when the assistant moves to another model and back', () => {
    const quants = [Q8, Q6, Q4];
    // the assistant runs q6 and he picks q4 on the page: the pick is stored beside the assistant's file
    const picked = storedQuantOf(quants, 'q4');
    expect(chosenQuantOf(quants, picked, 'q4')?.id).toBe('q4');
    // the assistant moves to another model's file: this model keeps the pick
    expect(chosenQuantOf(quants, picked, 'other-model')?.id).toBe('q4');
    // and back to this model by its menu row (its chosen quant)
    expect(chosenQuantOf(quants, picked, 'q4')?.id).toBe('q4');
    // a pick that is the studio's own is not stored, and the model follows the studio's pick again
    expect(chosenQuantOf(quants, storedQuantOf(quants, 'q6'), 'other-model')?.id).toBe('q6');
  });

  it('is a model of its own for a file with no origin', () => {
    expect(llmModelKeyOf(Q4)).toBe(REPO);
    expect(llmModelKeyOf({ id: 'mine/Q4.gguf' })).toBe('mine/Q4.gguf');
  });
});

describe('where a deleted choice goes', () => {
  it('to the nearest smaller quant that stays, else the nearest larger, else nowhere', () => {
    expect(successorOf(Q6, [Q8, Q4, Q3])?.id).toBe('q4');
    expect(successorOf(Q3, [Q8, Q6])?.id).toBe('q6');
    expect(successorOf(Q6, [Q6])).toBeUndefined();
  });
});
