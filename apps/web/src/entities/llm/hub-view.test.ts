import { describe, expect, it } from 'vitest';

import { f, w } from '../../shared/i18n/index.ts';
import { llmDetail, llmRepo } from '../../testing/llm-catalog.ts';
import { detailFacts, fetchFact, isHubSort } from './hub-view.ts';

const NOW = new Date('2026-10-19T15:00:00.000Z');
const norm = (parts: string[]): string[] => parts.map((part) => part.replaceAll(' ', ' '));

describe('the sorts', () => {
  it('knows the sorts by name', () => {
    expect(isHubSort('recommended')).toBe(true);
    expect(isHubSort('updated')).toBe(false);
  });
});

describe('detailFacts', () => {
  it('lists the facts the page may say as words, no mark among them, and the licence as a link when the repo gives one', () => {
    const facts = detailFacts(llmDetail(llmRepo('unsloth/q', { curated: { order: 0 } })));
    expect(facts.marks).toBe(0);
    const { hub } = w().web.entities.llm;
    const { hubWords } = w().web.shared.lib;
    expect(norm(facts.parts)).toEqual([
      'unsloth',
      '4B',
      hub.contextUpTo('262k'),
      'qwen35',
      hub.vision,
      norm([hubWords.downloads(4100, f().compact(4100))])[0],
      hubWords.likes(120, '120'),
    ]);
    const { meaning } = w().web.shared.lib.license;
    expect(facts.license).toEqual({
      name: 'apache-2.0',
      word: w().web.shared.lib.catalogQuery.licenses.yes,
      meaning: meaning.yes,
      hint: `${meaning.yes} (apache-2.0)`,
      href: 'https://www.apache.org/licenses/LICENSE-2.0',
    });
  });
});

describe('fetchFact', () => {
  it('counts the models and dates the data', () => {
    const parts = fetchFact({ state: 'fresh', fetchedAt: '2026-10-19T14:20:00.000Z' }, NOW, 64);
    expect(parts[0]).toBe(w().web.shared.lib.plural.modelCount(64));
    expect(parts[1]).toMatch(
      new RegExp(`^${w().web.shared.lib.hubWords.updatedToday('\\d\\d:\\d\\d')}$`),
    );
    expect(fetchFact({ state: 'fresh', fetchedAt: '2026-10-19T14:20:00.000Z' }, NOW)).toHaveLength(
      1,
    );
  });

  it('says the network or the limit holds it, and until when', () => {
    expect(fetchFact({ state: 'offline' }, NOW, 3)).toEqual([]);
    const offline = fetchFact({ state: 'offline', fetchedAt: '2026-10-18T10:00:00.000Z' }, NOW);
    const { hubWords } = w().web.shared.lib;
    expect(offline[0]).toBe(hubWords.noNetwork);
    expect(offline[1]).toMatch(new RegExp(`^${hubWords.listFrom('')}`));
    const limited = fetchFact({ state: 'rate-limited', retryAt: '2026-10-19T14:25:00.000Z' }, NOW);
    expect(limited[0]).toBe(hubWords.rateLimited);
    expect(limited[1]).toMatch(new RegExp(`^${hubWords.until('')}`));
    expect(fetchFact({ state: 'failed', fetchedAt: '2026-10-19T14:20:00.000Z' }, NOW)[0]).toBe(
      hubWords.updateFailed,
    );
  });
});
