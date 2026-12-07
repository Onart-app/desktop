import { describe, expect, it } from 'vitest';

import { deriveHubTriggers, exampleTriggers, readmeTriggers } from './triggers.ts';

describe('readmeTriggers', () => {
  it('reads the trigger words each README spells them', () => {
    const rows: [string, string, string[]][] = [
      ['plain label', 'Trigger word: ohwx', ['ohwx']],
      [
        'plural, many words',
        'Trigger words: ohwx, style one , third',
        ['ohwx', 'style one', 'third'],
      ],
      ['phrase', 'Trigger phrase: a photo of sks', ['a photo of sks']],
      ['token and keyword', 'trigger tokens: abc', ['abc']],
      ['bold label', '**Trigger words:** `l3n0v0`, `amateur`', ['l3n0v0', 'amateur']],
      ['backticks beat commas', 'Trigger word: `one, two` and `three`', ['one, two', 'three']],
      ['full-width colon', 'Trigger word： ohwx', ['ohwx']],
      ['trailing full stop and quotes', 'Trigger word: "ohwx".', ['ohwx']],
      ['an instruction with backticks', 'Use `ohwx` in your prompt to get the look', ['ohwx']],
      ['an instruction with quotes', 'Include "ohwx" to trigger the style.', ['ohwx']],
      ['a curly-quoted instruction', 'Please use “ohwx” in your prompt', ['ohwx']],
      [
        'first line that gives words wins',
        'Intro\nTrigger word:\nTrigger word: second',
        ['second'],
      ],
      ['a label with an empty rest is skipped', 'Trigger words:\nnothing here', []],
      ['an unrelated sentence', 'This trigger is wonderful. Use it wisely.', []],
      ['an instruction without a quoted word', 'use the word to trigger it', []],
      ['a word over 60 characters is dropped', `Trigger word: ${'x'.repeat(61)}, ok`, ['ok']],
      [
        'at most eight words',
        'Trigger words: a1, a2, a3, a4, a5, a6, a7, a8, a9, a10',
        ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'],
      ],
      ['duplicates collapse', 'Trigger words: a, A, a', ['a', 'A']],
    ];
    for (const [kind, readme, expected] of rows) {
      expect(readmeTriggers(readme), kind).toEqual(expected);
    }
  });
});

describe('exampleTriggers', () => {
  it('reads the shared start of the example prompts, as each kind of set gives it', () => {
    const rows: [string, string[], string[]][] = [
      ['two prompts share a start', ['l3n0v0, amateur photo', 'l3n0v0, a street'], ['l3n0v0']],
      [
        'the case is ignored; the first spelling is kept',
        ['Sks style, a', 'sks STYLE, b'],
        ['Sks style'],
      ],
      ['no shared start', ['a cat, x', 'a dog, y'], []],
      ['the most common start wins', ['a, 1', 'b, 2', 'b, 3', 'a, 4', 'b, 5'], ['b']],
      ['a tie goes to the first seen', ['a, 1', 'b, 2', 'b, 3', 'a, 4'], ['a']],
      ['one prompt with a token holding a digit', ['l3n0v0, amateur photo'], ['l3n0v0']],
      ['one prompt with a token holding an underscore', ['my_style, x'], ['my_style']],
      ['one prompt with a plain sentence', ['a cat on a sofa, soft light'], []],
      ['one prompt with a plain word', ['cat, soft light'], []],
      ['one prompt of several words with a digit', ['sks 2, x'], []],
      ['no prompts', [], []],
    ];
    for (const [kind, prompts, expected] of rows) {
      expect(exampleTriggers(prompts), kind).toEqual(expected);
    }
  });
});

describe('deriveHubTriggers', () => {
  const readme = 'Trigger word: from-readme';
  const widgetPrompts = ['ex1, a', 'ex1, b'];

  it('takes the card first, split at commas', () => {
    expect(
      deriveHubTriggers({ instancePrompt: ' ohwx , style,ohwx ', readme, widgetPrompts }),
    ).toEqual({ words: ['ohwx', 'style'], source: 'card' });
  });

  it('falls to the README when the card is empty or null', () => {
    expect(deriveHubTriggers({ instancePrompt: '  ', readme, widgetPrompts })).toEqual({
      words: ['from-readme'],
      source: 'readme',
    });
    expect(deriveHubTriggers({ readme, widgetPrompts })).toMatchObject({ source: 'readme' });
  });

  it('falls to the examples, then to nothing', () => {
    expect(deriveHubTriggers({ readme: 'nothing to see', widgetPrompts })).toEqual({
      words: ['ex1'],
      source: 'examples',
    });
    expect(deriveHubTriggers({ widgetPrompts: [] })).toEqual({ words: [], source: null });
  });

  it('keeps a long card phrase out of the chip row', () => {
    const words = deriveHubTriggers({
      instancePrompt: `${'x'.repeat(201)}, ok`,
      widgetPrompts: [],
    });
    expect(words).toEqual({ words: ['ok'], source: 'card' });
  });
});
