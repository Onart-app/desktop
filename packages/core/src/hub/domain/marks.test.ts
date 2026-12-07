import { describe, expect, it } from 'vitest';

import { isNsfw, realPrompt, repoName, timestampOf, widgetPrompts } from './marks.ts';

describe('isNsfw', () => {
  it.each([
    [['lora', 'nsfw'], true],
    [['LoRA', 'NSFW'], true],
    [['not-for-all-audiences'], true],
    [['lora', 'nsfw-ish', 'safe'], false],
    [[], false],
  ] as const)('%j is %s', (tags, nsfw) => {
    expect(isNsfw(tags)).toBe(nsfw);
  });
});

describe('small helpers', () => {
  it('takes the repo name after the slash', () => {
    expect(repoName('owner/Name.v2')).toBe('Name.v2');
  });

  it('normalises dates and drops text that is not one', () => {
    expect(timestampOf('2026-10-03T12:00:00Z')).toBe('2026-10-03T12:00:00.000Z');
    expect(timestampOf('later')).toBeUndefined();
    expect(timestampOf(undefined)).toBeUndefined();
  });

  it('keeps only prompts that say something', () => {
    expect(realPrompt(' - ')).toBeUndefined();
    expect(realPrompt('')).toBeUndefined();
    expect(realPrompt(undefined)).toBeUndefined();
    expect(realPrompt(' a cat ')).toBe('a cat');
    expect(
      widgetPrompts({ widget: [{ prompt: '-' }, { prompt: 'x, y' }, { image: 'u' }] }),
    ).toEqual(['x, y']);
  });
});
