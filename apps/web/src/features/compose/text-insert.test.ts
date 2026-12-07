import { describe, expect, it } from 'vitest';

import { insertSnippet } from './text-insert.ts';

describe('insertSnippet', () => {
  it('fills an empty field with the snippet as it is', () => {
    expect(insertSnippet('', 'minimal', { start: 0, end: 0 })).toEqual({
      text: 'minimal',
      caret: 7,
    });
    expect(insertSnippet('  ', 'a', { start: 2, end: 2 }).text).toBe('a');
  });

  it('appends after the text with a comma', () => {
    expect(insertSnippet('cat', 'in rain', { start: 3, end: 3 })).toEqual({
      text: 'cat, in rain',
      caret: 12,
    });
  });

  it('inserts in the middle between commas and puts the caret after the snippet', () => {
    const out = insertSnippet('cat, dog', 'owl', { start: 3, end: 3 });
    expect(out.text).toBe('cat, owl, dog');
    expect(out.caret).toBe('cat, owl'.length);
  });

  it('replaces the selection', () => {
    expect(insertSnippet('cat & dog', 'owl', { start: 4, end: 5 })).toMatchObject({
      text: 'cat, owl, dog',
    });
  });

  it('does not double a comma or add one after an opening bracket', () => {
    expect(insertSnippet('cat,', 'owl', { start: 4, end: 4 }).text).toBe('cat, owl');
    expect(insertSnippet('(cat, (', 'owl', { start: 7, end: 7 }).text).toBe('(cat, ( owl');
  });
});
