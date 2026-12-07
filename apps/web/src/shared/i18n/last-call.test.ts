import { describe, expect, it } from 'vitest';

import { language, setLanguage } from './index.ts';

describe('setLanguage keeps the last call', () => {
  // its own file: the English tree must not be loaded yet, so the loader is the one that is held
  it('never lets a slow English load of an earlier call set the language after a later call', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((done) => {
      release = done;
    });
    const slowEnglish = async () => {
      await held;
      return (await import('@onart/i18n/en')).en;
    };
    const toEnglish = setLanguage('en', ['en-GB'], slowEnglish);
    await setLanguage('uk', ['uk-UA']);
    release();
    await toEnglish;
    expect(language.value).toBe('uk');
    expect(document.documentElement.lang).toBe('uk');
  });
});
