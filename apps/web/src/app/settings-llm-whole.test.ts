import { describe, expect, it } from 'vitest';

import { setLanguage } from '../shared/i18n/index.ts';
import { listCount, modelNoun } from '../shared/lib/index.ts';
import { demoLlmStudio as studioWith } from '../testing/llm-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import {
  cardOf,
  llmRowOf,
  llmRowsDrawn,
  parts,
  showInstalled,
  useLlmHarness,
  openLlm,
} from './llm-harness.ts';
import { ctrlComma, find, onPage } from './settings-harness.ts';

useLlmHarness();

/** How many repos the fake studio lists with the toggle off (`m`) and on (`n`). */
/** The demo studio with two repos holding a file on this PC. */
function studioWithInstalled(): ReturnType<typeof studioWith> {
  const studio = studioWith();
  for (const repo of studio.hub.items.slice(0, 2)) {
    repo.installed = true;
  }
  return studio;
}

function totals(studio: ReturnType<typeof studioWith>): { n: number; m: number } {
  const rows = studio.hub.items.filter((repo) => repo.fit !== 'none');
  return { n: rows.filter((repo) => repo.installed).length, m: rows.length };
}

const status = (): string | undefined => parts('[data-testid="llm-status"]')[0];

describe('the catalogs open whole', () => {
  it('reads the count as n of m while «Лише встановлені» is on, and as today with it off', async () => {
    const studio = studioWithInstalled();
    await openLlm(studio);
    await llmRowsDrawn(3);
    const { n, m } = totals(studio);
    expect(status()).toBe(listCount(m, modelNoun));
    await showInstalled(studio);
    await until(() => {
      expect(status()).toBe(listCount({ n, whole: m }, modelNoun));
    });
    click(onPage('[data-testid="catalog-installed"]'));
    await until(() => {
      expect(status()).toBe(listCount(m, modelNoun));
    });
  });

  it('says it in English with «of» and asks the whole list only while the toggle is on', async () => {
    await setLanguage('en', ['en-US']);
    try {
      const studio = studioWithInstalled();
      await openLlm(studio);
      await llmRowsDrawn(3);
      const { n, m } = totals(studio);
      const callsOff = studio.hubCalls.length;
      expect(studio.hubCalls.every((call) => call.installed === false)).toBe(true);
      await showInstalled(studio);
      await until(() => {
        expect(status()).toBe(`${String(n)} of ${String(m)} ${m === 1 ? 'model' : 'models'}`);
      });
      // the second query is the first page of the list the toggle's off state shows
      expect(studio.hubCalls.length - callsOff).toBeLessThanOrEqual(2);
    } finally {
      await setLanguage('uk', ['uk-UA']);
    }
  });

  it('opens with the toggle off after the settings close and open again, and keeps it across a repo’s page and back', async () => {
    const studio = studioWithInstalled();
    await openLlm(studio);
    await llmRowsDrawn(3);
    await showInstalled(studio);
    const [kept] = studio.hub.items.filter((repo) => repo.installed && repo.fit !== 'none');
    click(llmRowOf(kept?.repo ?? ''));
    await until(() => {
      expect(cardOf()).toBe(kept?.repo);
    });
    click(onPage('[data-testid="llm-back"]'));
    await until(() => {
      expect(cardOf()).toBe('');
    });
    expect(onPage('[data-testid="catalog-installed"]').getAttribute('aria-pressed')).toBe('true');
    ctrlComma();
    await until(() => {
      expect(find('[data-settings-modal]')).toBeNull();
    });
    ctrlComma();
    await until(() => {
      expect(find('[data-testid="catalog-installed"]')).not.toBeNull();
    });
    expect(onPage('[data-testid="catalog-installed"]').getAttribute('aria-pressed')).toBe('false');
  });
});
