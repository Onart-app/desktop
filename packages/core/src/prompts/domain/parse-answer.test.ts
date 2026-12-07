import { describe, expect, it } from 'vitest';

import { parseCorrection } from './parse-answer.ts';

const ONE = { negative: false };
const TWO = { negative: true };

describe('parseCorrection', () => {
  it('reads one block and trims it', () => {
    expect(parseCorrection('<positive>\n a red fox \n</positive>', ONE)).toEqual({
      ok: true,
      correction: { positive: 'a red fox' },
    });
  });

  it('reads two blocks and trims them', () => {
    expect(
      parseCorrection('<positive>\n a red fox \n</positive>\n<negative> blur </negative>', TWO),
    ).toEqual({ ok: true, correction: { positive: 'a red fox', negative: 'blur' } });
  });

  it('drops a negative that was not asked for, even when the reply has one', () => {
    const parsed = parseCorrection('<positive>fox</positive><negative>blur</negative>', ONE);
    expect(parsed).toEqual({ ok: true, correction: { positive: 'fox' } });
    expect(parsed.ok && 'negative' in parsed.correction).toBe(false);
  });

  it('fails when the asked negative is missing', () => {
    expect(parseCorrection('<positive>fox</positive>', TWO)).toEqual({
      ok: false,
      reason: 'the answer has no negative prompt',
    });
    expect(parseCorrection('{"positive": "fox", "note": "Done."}', TWO)).toEqual({
      ok: false,
      reason: 'the answer has no negative prompt',
    });
  });

  it('reads the JSON answer with its note, trimmed, and drops a negative that was not asked', () => {
    const reply =
      '{"positive": " a fox in snow ", "negative": "blurry", "note": " Wrote it: fox. "}';
    expect(parseCorrection(reply, TWO)).toEqual({
      ok: true,
      correction: { positive: 'a fox in snow', negative: 'blurry', note: 'Wrote it: fox.' },
    });
    expect(parseCorrection(reply, ONE)).toEqual({
      ok: true,
      correction: { positive: 'a fox in snow', note: 'Wrote it: fox.' },
    });
  });

  it('reads JSON inside a code fence or after a word, and leaves out a blank note', () => {
    const fenced = 'Here it is:\n```json\n{"positive": "fox", "note": "  "}\n```';
    expect(parseCorrection(fenced, ONE)).toEqual({ ok: true, correction: { positive: 'fox' } });
  });

  it('takes a bare paragraph as the prompt when only the prompt was asked (a model that drops the format)', () => {
    const paragraph =
      'The image is a photorealistic close-up of an ancient oak tree standing alone against a soft misty forest.';
    expect(parseCorrection(paragraph, ONE)).toEqual({
      ok: true,
      correction: { positive: paragraph },
    });
    expect(parseCorrection(paragraph, TWO)).toEqual({
      ok: false,
      reason: 'the answer has no prompt',
    });
  });

  it('refuses a short remark and broken JSON as a bare prompt', () => {
    expect(parseCorrection('I am sorry, but I cannot help with that request.', ONE)).toEqual({
      ok: false,
      reason: 'the answer has no prompt',
    });
    expect(
      parseCorrection(
        '{"positive": "a fox with "quotes" that break the JSON and more words here", ',
        ONE,
      ),
    ).toEqual({ ok: false, reason: 'the answer has no prompt' });
  });

  it('takes the LAST pair when the model echoes or drafts first', () => {
    const reply =
      '<positive>draft</positive><negative>draft</negative>\nFinal:\n<positive>final</positive><negative>none</negative>';
    expect(parseCorrection(reply, TWO)).toEqual({
      ok: true,
      correction: { positive: 'final', negative: 'none' },
    });
    expect(parseCorrection(reply, ONE)).toEqual({ ok: true, correction: { positive: 'final' } });
  });

  it('ignores everything up to the last </think>, tags inside the thinking included', () => {
    const reply =
      '<think>try <positive>a</positive><negative>b</negative></think>\n<positive>real</positive><negative></negative>';
    expect(parseCorrection(reply, TWO)).toEqual({
      ok: true,
      correction: { positive: 'real', negative: '' },
    });
  });

  it('fails when the reply ends inside an unterminated <think>', () => {
    const reply = '<think>hmm <positive>a</positive><negative>b</negative>';
    expect(parseCorrection(reply, TWO)).toEqual({
      ok: false,
      reason: 'the answer ends inside the model’s thinking',
    });
  });

  it.each([
    ['no tags', 'Sure! Here is a better prompt.'],
    ['an unclosed positive', '<positive>x<negative>y</negative>'],
    ['a closing tag before its opening one', '</positive><positive><negative>y</negative>'],
    ['an empty reply', ''],
  ])('fails on %s', (_name, reply) => {
    expect(parseCorrection(reply, ONE).ok).toBe(false);
    expect(parseCorrection(reply, TWO).ok).toBe(false);
  });

  it('keeps multi-line text and angle brackets inside a block', () => {
    expect(
      parseCorrection('<positive>a <image1> b\nc</positive><negative>d</negative>', TWO),
    ).toEqual({ ok: true, correction: { positive: 'a <image1> b\nc', negative: 'd' } });
  });
});
