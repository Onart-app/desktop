import { LOCAL_MAKER } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { f, setLanguage, w } from '../i18n/index.ts';
import { clockText, dayText } from './format.ts';
import {
  compactCount,
  counted,
  detailGapLine,
  failureLine,
  fileKey,
  fold,
  hubFetchFact,
  narrowOf,
  releaseFact,
  withLicense,
} from './hub-words.ts';

const NOW = new Date('2026-10-19T15:00:00.000Z');
const hub = (): ReturnType<typeof w>['web']['shared']['lib']['hubWords'] =>
  w().web.shared.lib.hubWords;
const clockOf = (iso: string): string => clockText(Date.parse(iso));
const dayOf = (iso: string): string => dayText(Date.parse(iso));

describe('fold', () => {
  it('ignores case, diacritics, spaces and punctuation', () => {
    expect(fold('Café')).toBe(fold('cafe'));
    expect(fold('ink wash')).toBe(fold('Ink-Wash'));
    expect(fold(' é ')).toBe('e');
  });
});

describe('counted', () => {
  it('agrees the noun with a small number and takes the genitive after a compact one', () => {
    const forms = w().web.shared.lib.hubWords.likes;
    expect(counted(1, forms)).toBe(forms(1, '1'));
    expect(counted(120, forms)).toBe(forms(120, '120'));
    expect(counted(4100, forms).replaceAll('\u00a0', ' ')).toBe(
      forms(4100, f().compact(4100)).replace(/\s/gu, ' '),
    );
  });
});

describe('compactCount', () => {
  it('writes a small figure whole and a big one compact', () => {
    expect(compactCount(48)).toBe('48');
    expect(compactCount(1200).replaceAll('\u00a0', ' ')).toBe(
      f().compact(1200).replace(/\s/gu, ' '),
    );
    expect(compactCount(3_400_000).replaceAll('\u00a0', ' ')).toBe(
      f().compact(3_400_000).replace(/\s/gu, ' '),
    );
  });
});

describe('releaseFact', () => {
  it('words a day and a timestamp as the same date in UTC, with the whole date for the hover', () => {
    const expected = { text: '14 вер. 2026', hint: 'Дата релізу: 14 вересня 2026 р.' };
    expect(releaseFact('2026-09-14')).toEqual(expected);
    expect(releaseFact('2026-09-14T23:30:00.000Z')).toEqual(expected);
  });

  it('says nothing for a missing or broken date', () => {
    expect(releaseFact(undefined)).toBeUndefined();
    expect(releaseFact('soon')).toBeUndefined();
  });
});

describe('hubFetchFact', () => {
  it('counts what it is given and dates a fresh answer', () => {
    const parts = hubFetchFact(
      { state: 'fresh', fetchedAt: '2026-10-19T14:20:00.000Z' },
      NOW,
      '64 models',
    );
    expect(parts).toEqual(['64 models', hub().updatedToday(clockOf('2026-10-19T14:20:00.000Z'))]);
    expect(
      hubFetchFact({ state: 'fresh', fetchedAt: '2026-10-19T14:20:00.000Z' }, NOW),
    ).toHaveLength(1);
    expect(hubFetchFact({ state: 'fresh' }, NOW, '3 LoRA')).toEqual(['3 LoRA']);
  });

  it('says how many rows the filters keep out right after the count, and nothing when none', () => {
    expect(hubFetchFact({ state: 'fresh' }, NOW, '3 LoRA', 4)).toEqual([
      '3 LoRA',
      hub().hidden('4'),
    ]);
    expect(hubFetchFact({ state: 'fresh' }, NOW, '3 LoRA', 0)).toEqual(['3 LoRA']);
    // a card has no count to be hidden from
    expect(hubFetchFact({ state: 'fresh' }, NOW, undefined, 4)).toEqual([]);
  });

  it('dates another day by its date, not its clock', () => {
    const parts = hubFetchFact({ state: 'fresh', fetchedAt: '2026-10-03T10:00:00.000Z' }, NOW);
    expect(parts).toEqual([hub().updatedOn(dayOf('2026-10-03T10:00:00.000Z'))]);
  });

  it('says the network, the limit or a failure, and nothing when there is no data', () => {
    expect(hubFetchFact({ state: 'offline' }, NOW)).toEqual([]);
    expect(hubFetchFact({ state: 'offline', fetchedAt: '2026-10-19T14:20:00.000Z' }, NOW)[0]).toBe(
      hub().noNetwork,
    );
    const limited = hubFetchFact(
      { state: 'rate-limited', retryAt: '2026-10-19T14:25:00.000Z' },
      NOW,
    );
    expect(limited).toEqual([hub().rateLimited, hub().until(clockOf('2026-10-19T14:25:00.000Z'))]);
    expect(hubFetchFact({ state: 'rate-limited' }, NOW)).toEqual([hub().rateLimited]);
    expect(hubFetchFact({ state: 'failed' }, NOW)).toEqual([hub().updateFailed]);
  });
});

describe('the words of a failed call', () => {
  it('words a downloader slug, and an unknown one generically', () => {
    expect(failureLine('http')).toBe(hub().failure.http);
    expect(failureLine('toString')).toBe(w().common.couldNotLoad);
    expect(fileKey('a/b', 'c')).toBe('a/b\u0000c');
  });
});

describe('detailGapLine', () => {
  const conflict = (reason: string) => ({ code: 'CONFLICT', data: { reason } });

  it('names the network for offline and rate limits', () => {
    expect(detailGapLine(conflict('offline'), 'No model')).toEqual({
      text: hub().refusals.offline,
      network: true,
    });
    expect(detailGapLine(conflict('rate-limited'), 'No model')).toEqual({
      text: hub().rateLimited,
      network: true,
    });
  });

  it('knows a gated repo only where the catalog asks for it', () => {
    expect(detailGapLine(conflict('gated'), 'No model', true).text).toBe(hub().refusals.gated);
    expect(detailGapLine(conflict('gated'), 'No LoRA').text).toBe('No LoRA');
  });

  it('falls back to the empty words', () => {
    expect(detailGapLine(new Error('x'), 'No LoRA')).toEqual({
      text: 'No LoRA',
      network: false,
    });
  });
});

describe('withLicense', () => {
  it('says the licence as a word with its page when the repo gives one, and nothing without a licence', () => {
    expect(withLicense(['a'], 1, { code: 'mit', kind: 'yes', link: 'https://x/l' })).toEqual({
      parts: ['a'],
      marks: 1,
      license: {
        name: 'mit',
        word: w().web.shared.lib.catalogQuery.licenses.yes,
        meaning: w().web.shared.lib.license.meaning.yes,
        hint: `${w().web.shared.lib.license.meaning.yes} (mit)`,
        href: 'https://x/l',
      },
    });
    expect(
      withLicense(['a'], 0, { code: 'mit', kind: 'yes', link: undefined }).license?.href,
    ).toBeNull();
    expect(withLicense(['a'], 0, { code: undefined, kind: undefined, link: undefined })).toEqual({
      parts: ['a'],
      marks: 0,
      license: null,
    });
  });
});

describe('narrowOf', () => {
  it('narrows by the own-file id on a part of three letters or more of the language word for those files, in each language', async () => {
    try {
      for (const [language, tags] of [
        ['uk', ['uk-UA']],
        ['en', ['en-US']],
      ] as const) {
        await setLanguage(language, [...tags]);
        const own = w().web.shared.lib.catalogQuery.localProvider;
        // The longest token of the word carries the parts; a token of two letters or fewer would not narrow on its own.
        const token = own.split(' ').reduce((a, b) => (b.length > a.length ? b : a), '');
        expect(token.length).toBeGreaterThanOrEqual(3);
        expect(narrowOf(`  ${own.toUpperCase()} `)).toBe(LOCAL_MAKER);
        expect(narrowOf(token.slice(0, 3))).toBe(LOCAL_MAKER);
        expect(narrowOf(token)).toBe(LOCAL_MAKER);
        expect(narrowOf(token.slice(0, 2))).toBe(token.slice(0, 2));
        expect(narrowOf(' flux ')).toBe('flux');
      }
    } finally {
      await setLanguage('uk', ['uk-UA']);
    }
  });
});
