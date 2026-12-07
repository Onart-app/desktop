import { describe, expect, it } from 'vitest';

import { w } from '../../i18n/index.ts';
import { parseKeys } from './parse-keys.ts';

const keys = (spec: string): string[] =>
  parseKeys(spec).map((token) =>
    token.kind === 'key' || token.kind === 'word' ? token.text : token.kind,
  );

describe('parseKeys', () => {
  it('makes every key of a combo its own keycap joined by a plus', () => {
    expect(keys('Ctrl+Shift+S')).toEqual(['Ctrl', 'plus', 'Shift', 'plus', 'S']);
  });

  it('spells browser key names the studio way', () => {
    expect(keys('Space')).toEqual([w().web.shared.ui.keySpace]);
    expect(keys('Delete')).toEqual(['Del']);
    expect(keys('ArrowLeft')).toEqual(['←']);
  });

  it('separates alternatives with a slash', () => {
    expect(keys('Alt+↑ / ↓')).toEqual(['Alt', 'plus', '↑', 'or', '↓']);
  });

  it('keeps the plus key itself and leaves non-keys as plain words', () => {
    expect(keys('Ctrl++')).toEqual(['Ctrl', 'plus', '+']);
    expect(parseKeys('wheel')).toEqual([{ kind: 'word', text: 'wheel' }]);
  });

  it('makes Home, End and a digit range one keycap each', () => {
    expect(parseKeys('↑ / ↓ / Home / End').filter((t) => t.kind === 'key')).toHaveLength(4);
    expect(parseKeys('Alt+1…9')).toEqual([
      { kind: 'key', text: 'Alt' },
      { kind: 'plus' },
      { kind: 'key', text: '1…9' },
    ]);
    expect(parseKeys('PgUp')).toEqual([{ kind: 'key', text: 'PgUp' }]);
  });
});
