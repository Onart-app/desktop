import { afterEach, describe, expect, it } from 'vitest';

import { buttons } from './shell-page.ts';
import { setShellLanguage, shellLanguage, words } from './speech.ts';

describe('the shell language', () => {
  afterEach(async () => {
    await setShellLanguage('uk');
  });

  // first: it needs the English tree not yet loaded, so the loader is the one that is held
  it('keeps the last call: a slow English load of an earlier call never sets the language after a later one', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((done) => {
      release = done;
    });
    const slowEnglish = async () => {
      await held;
      return (await import('@onart/i18n/en')).en;
    };
    const toEnglish = setShellLanguage('en', slowEnglish);
    await setShellLanguage('uk');
    release();
    await toEnglish;
    expect(shellLanguage()).toBe('uk');
  });

  it('speaks Ukrainian until told otherwise, and English after the switch', async () => {
    const ukrainian = buttons().quit.label;
    expect(shellLanguage()).toBe('uk');
    await setShellLanguage('en');
    expect(shellLanguage()).toBe('en');
    expect(words().shellPage.buttons.quit).toBe('Quit');
    expect(buttons().quit.label).not.toBe(ukrainian);
  });
});
