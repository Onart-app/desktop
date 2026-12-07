import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { authorLabel, promptLines } from './turn-labels.ts';

describe('authorLabel', () => {
  it('leaves the studio’s own user unnamed and marks an agent with the terminal', () => {
    expect(authorLabel('user')).toEqual({ name: '', agent: false, hint: '' });
    // any agent is «Агент»; its slug is only in the tooltip, and the CLI's default one not even there
    const agent = w().web.entities.frame.agent;
    expect(authorLabel('agent:claude')).toEqual({
      name: agent,
      agent: true,
      hint: `${agent} CLI (claude)`,
    });
    expect(authorLabel('agent:cli')).toEqual({
      name: agent,
      agent: true,
      hint: `${agent} CLI`,
    });
  });
});

describe('promptLines', () => {
  it('gives a short prompt one line and a long one two', () => {
    expect(promptLines('a cat', 600)).toBe(1);
    expect(promptLines('', 600)).toBe(1);
    expect(promptLines('x'.repeat(200), 600)).toBe(2);
  });

  it('leans towards two lines near the edge so no text is cut', () => {
    const perLine = Math.floor(600 / 7.5);
    expect(promptLines('x'.repeat(perLine), 600)).toBe(2);
    expect(promptLines('x'.repeat(perLine - 6), 600)).toBe(1);
  });

  it('copes with a width of nothing', () => {
    expect(promptLines('hello', 0)).toBe(2);
  });
});
