import { describe, expect, it } from 'vitest';

import { formatLocale, resolve } from './languages.ts';

describe('resolve', () => {
  it('takes the first preferred tag whose base is a language of ours', () => {
    expect(resolve(['de-DE', 'uk-UA', 'en'])).toBe('uk');
    expect(resolve(['en-GB', 'uk'])).toBe('en');
  });

  it('answers English when no preferred language is ours', () => {
    expect(resolve(['de-DE', 'fr'])).toBe('en');
    expect(resolve([])).toBe('en');
  });
});

describe('formatLocale', () => {
  it("keeps the device's own tag when its base is the chosen language, else the base", () => {
    expect(formatLocale('en', ['uk-UA', 'en-GB'])).toBe('en-GB');
    expect(formatLocale('en', ['uk-UA'])).toBe('en');
    expect(formatLocale('uk', ['en-US'])).toBe('uk');
  });
});
