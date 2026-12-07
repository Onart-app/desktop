import { uk } from '@onart/i18n';
import { describe, expect, it } from 'vitest';

import { w } from '../i18n/index.ts';

import { licenseFact, licenseOf } from './license.ts';

describe('licenseOf', () => {
  it('says the licence as a word of the class the studio judged, with its meaning and code in the tooltip and the page to read it on', () => {
    expect(licenseOf('mit', 'yes', 'https://x/l')).toEqual({
      name: 'mit',
      word: w().web.shared.lib.catalogQuery.licenses.yes,
      meaning: w().web.shared.lib.license.meaning.yes,
      hint: `${w().web.shared.lib.license.meaning.yes} (mit)`,
      href: 'https://x/l',
    });
    expect(licenseOf('cc-by-nc-4.0', 'no')?.word).toBe(w().web.shared.lib.catalogQuery.licenses.no);
  });

  it('reads a licence answered without a class as unchecked, and says nothing for a repo with no licence', () => {
    expect(licenseOf('mit', undefined)?.hint).toBe(
      `${w().web.shared.lib.license.meaning.unknown} (mit)`,
    );
    expect(licenseOf(undefined, undefined)).toBeNull();
  });

  it('words the Hugging Face code «other» and keeps the code in the tooltip', () => {
    const fact = licenseOf('other', undefined);

    expect(fact?.name).toBe(w().web.shared.lib.license.codeNames.other);
    expect(fact?.hint).toBe(`${fact?.meaning ?? ''} (${fact?.name ?? ''}, other)`);
  });
});

describe('licenseFact', () => {
  it('takes the class a manifest already states', () => {
    expect(licenseFact('qwen-research', 'outputs').word).toBe(
      w().web.shared.lib.catalogQuery.licenses.outputs,
    );
  });
});

describe('the licences of Civitai', () => {
  it.each([
    ['civitai-sell', 'yes', 'Civitai: можна продавати модель'],
    ['civitai-use', 'outputs', 'Civitai: можна продавати зображення'],
    ['civitai-none', 'no', 'Civitai: лише некомерційно'],
  ] as const)(
    'names %s for the page and for the tooltip in place of the code',
    (code, klass, name) => {
      const fact = licenseOf(code, klass);

      expect(fact?.name).toBe(name);
      expect(fact?.hint).toBe(`${fact?.meaning ?? ''} (${name})`);
      expect(fact?.hint).not.toContain(code);
    },
  );
});

describe('an unread licence', () => {
  it('reads as the tree names it, whether the manifest leaves the name out or holds the old Ukrainian word', () => {
    const unread = w().web.shared.lib.license.unread;
    expect(licenseFact(undefined, 'unknown').name).toBe(unread);
    expect(licenseFact(uk.web.shared.lib.license.unread, 'unknown').name).toBe(unread);
  });
});
