import { w } from '../../i18n/index.ts';
/** One piece of a shortcut hint: a keycap, a plain word, the thin «+» of a combo or the «/» between alternatives. */
export type KeyToken =
  | { kind: 'key'; text: string }
  | { kind: 'word'; text: string }
  | { kind: 'plus' }
  | { kind: 'or' };

/** How the browser names a key, as the studio spells it on a keycap. */
const keyNames = (): Readonly<Record<string, string>> => ({
  Space: w().web.shared.ui.keySpace,
  Delete: 'Del',
  Escape: 'Esc',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
});

/** A keycap is a named key, an F-key, an arrow, a digit range («1…9», one keycap) or any single character; anything else is a word. */
const IS_KEY =
  /^(Ctrl|Shift|Alt|Enter|Esc|Space|Пробіл|Del|Tab|Home|End|PgUp|PgDn|Backspace|F\d{1,2}|[←→↑↓]|\d…\d|.)$/u;

/**
 * Splits a shortcut hint into tokens: `Ctrl+Shift+S` is [Ctrl] + [Shift] + [S]; ` / ` separates
 * alternatives (`Alt+↑ / ↓`); a «+» between two characters joins a combo, so the plus key itself
 * survives as `Ctrl++`. Text that is not a key (`колесо`) stays a plain word, never a keycap.
 */
export function parseKeys(spec: string): KeyToken[] {
  const tokens: KeyToken[] = [];
  spec.split(' / ').forEach((alternative, index) => {
    if (index > 0) {
      tokens.push({ kind: 'or' });
    }
    alternative
      .trim()
      .split(/(?<=.)\+(?=.)/u)
      .forEach((part, position) => {
        if (position > 0) {
          tokens.push({ kind: 'plus' });
        }
        const text = keyNames()[part] ?? part;
        tokens.push({ kind: IS_KEY.test(text) ? 'key' : 'word', text });
      });
  });
  return tokens;
}
