import { beforeEach, expect } from 'vitest';

import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { openCatalog, useCatalogHarness } from './loras-harness.ts';
import { find, onPage } from './settings-harness.ts';

import type { HarnessStudio, Mounted } from './settings-harness.ts';

// the helpers the two catalogs' sections read the page with are the «LoRA» harness's own
export { parts, pressKey, textAt, type } from './loras-harness.ts';

/** The section's root. */
const SECTION = '[data-testid="settings-llm"]';

/** Registers the hooks every test of the «Асистент» section needs: the catalog's, and the filters' start (nothing saved: the studio's own rest, «Підтримуються»). */
export function useLlmHarness(): void {
  useCatalogHarness();
  beforeEach(() => {
    localStorage.removeItem('onart.llm-hub.filters');
  });
}

/** The «Асистент» section, open and drawn, on `studio`. */
export const openLlm = <S extends HarnessStudio>(
  studio: S,
  path = '/settings/llm',
): Promise<Mounted<S>> => openCatalog(studio, path, SECTION);

/** The id of the open page (a repo, an installed id or `@external`), or `''`. */
export const cardOf = (): string | undefined => find(SECTION)?.dataset.card;

/** Escapes an id for an attribute selector (an installed id holds backslashes). */
const esc = (id: string): string => id.replaceAll('\\', '\\\\');

/** The row of one repo or installed model (they share the `llm-row-<id>` test id). */
export const llmRowOf = (id: string): HTMLElement => onPage(`[data-testid="llm-row-${esc(id)}"]`);
/** The ids of the rows drawn, in order. */
export const rowIds = (): string[] =>
  [...document.body.querySelectorAll<HTMLElement>('[data-testid="llm-name"]')].map(
    (name) => name.dataset.llmRow ?? '',
  );
/** Waits until the list has drawn `count` rows. */
export const llmRowsDrawn = (count: number): Promise<void> =>
  until(() => {
    expect(rowIds()).toHaveLength(count);
  });
/** A part of a row, by its test id; a failure when the row has none. */
export function llmInRow(id: string, testid: string): HTMLElement {
  const found = llmRowOf(id).querySelector<HTMLElement>(`[data-testid="${testid}"]`);
  if (found === null) {
    throw new Error(`the row of ${id} has no ${testid}`);
  }
  return found;
}
/** A part of a row, or null. */
export const maybeInRow = (id: string, testid: string): HTMLElement | null =>
  llmRowOf(id).querySelector<HTMLElement>(`[data-testid="${testid}"]`);
/** The word of a row's state. */
export const llmWordOf = (id: string): string =>
  maybeInRow(id, 'llm-word')?.textContent.trim() ?? '';

/** Presses «Лише встановлені» of the head and waits until the list has asked for it. */
export async function showInstalled(studio: {
  hubCalls: { installed?: boolean | undefined }[];
}): Promise<void> {
  click(onPage('[data-testid="catalog-installed"]'));
  await until(() => {
    expect(studio.hubCalls.at(-1)).toMatchObject({ installed: true });
  });
}

/** The labels of the menu rows open now. */
export const menuLabels = (): string[] =>
  [...document.body.querySelectorAll('.c-menu__item')].map((item) => item.textContent.trim());
