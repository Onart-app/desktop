import { describe, expect, it } from 'vitest';

import { fakeLorasStudio, hubRepo } from '../testing/loras-studio.ts';
import { loraEntry } from '../testing/params-studio.ts';
import { click } from './gallery-harness.ts';
import { detailOf, openLoras, pressKey, rowsDrawn, useLorasHarness } from './loras-harness.ts';
import { atStudio, onPage, settingsReady } from './settings-harness.ts';

import type { LorasStudio } from '../testing/loras-studio.ts';
import { until } from '../testing/until.ts';

useLorasHarness();

/** The LoRA icon of the parameters panel's «LoRA» row: it opens the menu. */
const loraCell = (): HTMLElement => {
  const button = document.body.querySelector<HTMLElement>(
    '.c-params-panel button[aria-label="LoRA"]',
  );
  if (button === null) {
    throw new Error('no LoRA icon');
  }
  return button;
};

/** The open menu's row that says `label`. */
function menuRow(label: string): HTMLElement {
  const row = [...document.body.querySelectorAll<HTMLElement>('.c-menu__item')].find((one) =>
    one.textContent.includes(label),
  );
  if (row === undefined) {
    throw new Error(`no menu row ${label}`);
  }
  return row;
}

/** Opens the panel's LoRA menu and waits for its action rows. */
async function openMenu(): Promise<void> {
  click(loraCell());
  await until(() => {
    menuRow('Відкрити теку');
  });
}

describe('«Знайти LoRA» in the parameters panel', () => {
  it('opens the list for the panel’s model, and resets the «Лише встановлені» toggle, the page and the search', async () => {
    const studio: LorasStudio = fakeLorasStudio([hubRepo('acme/pencil-sketch')]);
    studio.catalog = [loraEntry('mine.safetensors', { label: 'mine' })];
    const m = await openLoras(studio);
    await rowsDrawn(1);
    click(onPage('[data-testid="catalog-installed"]'));
    await until(() => {
      expect(onPage('[data-testid="catalog-installed"]').getAttribute('aria-pressed')).toBe('true');
    });
    pressKey('Escape');
    await atStudio(m);

    await openMenu();
    click(menuRow('Знайти LoRA'));
    await settingsReady();
    expect(m.router.currentRoute.value.fullPath).toBe(
      `/p/${m.studio.project}?settings=local-models`,
    );
    await until(() => {
      expect(onPage('[data-testid="catalog-installed"]').getAttribute('aria-pressed')).toBe(
        'false',
      );
    });
    expect(detailOf()).toBe('');
  });
});
