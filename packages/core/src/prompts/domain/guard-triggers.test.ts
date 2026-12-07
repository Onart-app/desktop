import { describe, expect, it } from 'vitest';

import { guardTriggers } from './guard-triggers.ts';

describe('guardTriggers', () => {
  it('leaves a prompt that has every word, whatever its case or punctuation', () => {
    const positive = 'The image is a DARKBRUSH-style ink painting; "lumen skin," glowing.';
    expect(guardTriggers(positive, ['darkbrush style', 'Lumen Skin'])).toBe(positive);
  });

  it('puts a missing word in front, once, in the leading form', () => {
    expect(guardTriggers('A fox in snow.', ['inkwash', 'inkwash', 'INKWASH!'])).toBe(
      'inkwash, A fox in snow.',
    );
  });

  it('adds only the words that are missing, in order', () => {
    expect(guardTriggers('A fox, lumen skin, in snow.', ['inkwash', 'lumen skin', 'sumi'])).toBe(
      'inkwash, sumi, A fox, lumen skin, in snow.',
    );
  });

  it('matches a multi-word phrase as a whole, not as a part of a longer word', () => {
    expect(guardTriggers('A darkbrushed fox.', ['darkbrush'])).toBe(
      'darkbrush, A darkbrushed fox.',
    );
    expect(guardTriggers('A dark brush style fox.', ['dark brush'])).toBe(
      'A dark brush style fox.',
    );
    expect(guardTriggers('A brush dark fox.', ['dark brush'])).toBe(
      'dark brush, A brush dark fox.',
    );
  });

  it('reads Chinese and other scripts and ignores empty words', () => {
    expect(guardTriggers('水墨风格的狐狸', ['水墨风格', ' ', '!!!'])).toBe('水墨风格的狐狸');
    expect(guardTriggers('a fox', [])).toBe('a fox');
  });
});
