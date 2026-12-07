import { describe, expect, it } from 'vitest';

import { promptCase, promptKindOf } from './prompt-case.ts';

describe('promptCase', () => {
  it.each([
    ['empty', ''],
    ['spaces', '   '],
    ['whitespace and newlines', ' \n\t '],
  ])('a %s positive is create', (_name, positive) => {
    expect(promptCase({ positive }).mode).toBe('create');
  });

  it('an absent negative is closed, an empty or blank one is new, text is edit', () => {
    expect(promptCase({ positive: 'a' }).negative).toBe('closed');
    expect(promptCase({ positive: 'a', negative: '' }).negative).toBe('new');
    expect(promptCase({ positive: 'a', negative: ' \n' }).negative).toBe('new');
    expect(promptCase({ positive: 'a', negative: 'blur' }).negative).toBe('edit');
  });

  it('an area kind makes an area request with no base picture, and the remove kind runs the remove text', () => {
    expect(promptKindOf(promptCase({ positive: '', areaKind: 'edit' }))).toBe('area');
    expect(promptKindOf(promptCase({ positive: '', areaKind: 'remove' }))).toBe('remove');
    expect(
      promptKindOf(
        promptCase({ positive: '', pictures: [{ role: 'base', image: 'frm_aaaaaaaaaa' }] }),
      ),
    ).toBe('area');
    expect(promptKindOf(promptCase({ positive: 'a' }))).toBe('edit');
  });

  it('works the six cases out from the input', () => {
    expect(promptCase({ positive: '' })).toEqual({ mode: 'create', negative: 'closed' });
    expect(promptCase({ positive: '', negative: '' })).toEqual({ mode: 'create', negative: 'new' });
    expect(promptCase({ positive: '', negative: 'x' })).toEqual({
      mode: 'create',
      negative: 'edit',
    });
    expect(promptCase({ positive: 'a' })).toEqual({ mode: 'edit', negative: 'closed' });
    expect(promptCase({ positive: 'a', negative: '' })).toEqual({ mode: 'edit', negative: 'new' });
    expect(promptCase({ positive: 'a', negative: 'x' })).toEqual({
      mode: 'edit',
      negative: 'edit',
    });
  });
});
