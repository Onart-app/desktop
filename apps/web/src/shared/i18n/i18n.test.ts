import { uk } from '@onart/i18n';
import { computed } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';

import { formatGb, profileWord } from '../lib/index.ts';
import { language, setLanguage, w } from './index.ts';

afterEach(async () => {
  await setLanguage('uk', ['uk-UA']);
});

describe('a switch of language is live', () => {
  it('redraws what read the tree inside a computed, and writes the formatters and plurals in the new language', async () => {
    const label = computed(
      () => `${w().web.shared.lib.plural.framesWord(5)} ${formatGb(2.5 * 1024 ** 3)}`,
    );
    expect(label.value).toBe(`${uk.web.shared.lib.plural.framesWord(5)} 2,5GB`);
    expect(language.value).toBe('uk');

    await setLanguage('en', ['en-GB']);

    expect(label.value).toBe('5 frames 2.5GB');
    expect(language.value).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(formatGb(16.1 * 1024 ** 3)).toBe('16.1GB');
    // the plural rule is the language's own: English has no «few», so 21 is plural
    expect(w().web.shared.lib.plural.frame(21)).toBe('frames');
    expect(profileWord('sketch')).toBe('Sketch');
    expect(profileWord('poster')).toBeUndefined();
  });
});
