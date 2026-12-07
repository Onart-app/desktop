import { describe, expect, it } from 'vitest';

import { f, setLanguage, w } from '../../shared/i18n/index.ts';
import { detailFacts, fetchFact, hubFacts, isHubSort } from './hub-view.ts';

import type { HubDetail, HubRepo } from '@onart/contracts';

const hubWords = () => w().web.shared.lib.hubWords;

const repo = (name: string, over: Partial<HubRepo> = {}): HubRepo => ({
  repo: `acme/${name}`,
  author: 'acme',
  name,
  provider: 'huggingface',
  likes: 10,
  downloads: 100,
  kind: 'image',
  nsfw: false,
  fileCount: 1,
  installed: false,
  ...over,
});

describe('the sorts', () => {
  it('knows the sorts by name', () => {
    expect(isHubSort('updated')).toBe(true);
    expect(isHubSort('recommended')).toBe(false);
  });
});

describe('hubFacts', () => {
  it('says author, likes, downloads and the file count as words, no mark among them (the card’s marks are icons)', () => {
    expect(hubFacts(repo('x'))).toEqual({
      parts: ['acme', hubWords().likes(10, '10'), hubWords().downloads(100, '100')],
      marks: 0,
    });
    expect(
      hubFacts(repo('x', { kind: 'edit', nsfw: true, likes: 1, downloads: 2, fileCount: 3 })),
    ).toEqual({
      parts: [
        'acme',
        hubWords().likes(1, '1'),
        hubWords().downloads(2, '2'),
        w().web.entities.lora.hub.files(3, '3'),
      ],
      marks: 0,
    });
  });

  it('shortens big counts and leaves a zero out', () => {
    expect(hubFacts(repo('x', { likes: 4100, downloads: 1_200_000 })).parts).toEqual([
      'acme',
      hubWords().likes(4100, f().compact(4100)),
      hubWords().downloads(1_200_000, f().compact(1_200_000)),
    ]);
    expect(hubFacts(repo('x', { likes: 0, downloads: 0 })).parts).toEqual(['acme']);
  });
});

describe('fetchFact', () => {
  const now = new Date('2026-10-18T15:00:00');
  const at = (time: string, day = '2026-10-18'): string => new Date(`${day}T${time}`).toISOString();

  it('counts a fresh list and dates it: the time today, the date another day', () => {
    expect(fetchFact({ state: 'fresh', fetchedAt: at('14:20:00') }, now, 133)).toEqual([
      '133 LoRA',
      hubWords().updatedToday('14:20'),
    ]);
    const old = fetchFact({ state: 'fresh', fetchedAt: at('14:20:00', '2026-10-03') }, now, 1);
    expect(old[1]).toMatch(new RegExp(`^${hubWords().updatedOn('')}`));
    // a detail has no count, and a fresh one says nothing
    expect(fetchFact({ state: 'fresh', fetchedAt: at('14:20:00') }, now)).toEqual([
      hubWords().updatedToday('14:20'),
    ]);
    expect(fetchFact({ state: 'fresh' }, now)).toEqual([]);
  });

  it('says offline with the age of the cache, and nothing with no cache', () => {
    expect(fetchFact({ state: 'offline', fetchedAt: at('12:05:00') }, now, 9)).toEqual([
      hubWords().noNetwork,
      hubWords().listFrom('12:05'),
    ]);
    expect(fetchFact({ state: 'offline' }, now, 0)).toEqual([]);
  });

  it('says rate-limited until retryAt', () => {
    expect(
      fetchFact({ state: 'rate-limited', fetchedAt: at('12:05:00'), retryAt: at('14:25:00') }, now),
    ).toEqual([hubWords().rateLimited, hubWords().until('14:25')]);
    expect(fetchFact({ state: 'rate-limited' }, now)).toEqual([hubWords().rateLimited]);
  });

  it('says failed with the age of the cache', () => {
    expect(fetchFact({ state: 'failed', fetchedAt: at('12:05:00') }, now)).toEqual([
      hubWords().updateFailed,
      hubWords().listFrom('12:05'),
    ]);
    expect(fetchFact({ state: 'failed' }, now)).toEqual([hubWords().updateFailed]);
  });
});

describe('detailFacts', () => {
  const detail = (over: Partial<HubDetail> = {}): HubDetail => ({
    ...repo('x', { lastModified: '2026-10-03T10:00:00.000Z' }),
    revision: 'a'.repeat(40),
    url: 'https://huggingface.co/acme/x',
    readme: '',
    document: [],
    images: [],
    triggerWords: [],
    triggerSource: null,
    files: [],
    fetch: { state: 'fresh' },
    ...over,
  });

  it('adds the date of the last change to the row’s facts', () => {
    const { parts, license } = detailFacts(detail());
    expect(parts.slice(0, 3)).toEqual([
      'acme',
      hubWords().likes(10, '10'),
      hubWords().downloads(100, '100'),
    ]);
    expect(parts[3]).toMatch(new RegExp(`^${hubWords().updatedOn('')}`));
    expect(license).toBeNull();
  });

  it('leads with the release date, the repo’s creation, and leaves it out without one', () => {
    expect(detailFacts(detail({ createdAt: '2026-09-01T10:00:00.000Z' })).release).toEqual({
      text: f().releaseShort(Date.parse('2026-09-01T10:00:00.000Z')),
      hint: hubWords().releaseHint(f().releaseLong(Date.parse('2026-09-01T10:00:00.000Z'))),
    });
    expect(detailFacts(detail()).release).toBeUndefined();
  });
});

describe('hubFacts in a switched language', () => {
  it('words a repo seen before in the language the window speaks now', async () => {
    const several = repo('many', { fileCount: 3 });
    const before = hubFacts(several).parts.at(-1);
    expect(before).toBe(w().web.shared.lib.plural.fileCount(3));
    await setLanguage('en', ['en-GB']);
    try {
      expect(hubFacts(several).parts.at(-1)).toBe('3 files');
      expect(hubFacts(several).parts.at(-1)).not.toBe(before);
    } finally {
      await setLanguage('uk', ['uk-UA']);
    }
  });
});
