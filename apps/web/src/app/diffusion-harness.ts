import { expect } from 'vitest';

import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { openCatalogTab } from './models-harness.ts';
import { find, onPage } from './settings-harness.ts';

import type { HarnessStudio, Mounted } from './settings-harness.ts';

export { cellValue, pickFrom } from './loras-harness.ts';
export { toastButton, toasts, useModelsHarness as useDiffusionHarness } from './models-harness.ts';

/** The section's root. */
const SECTION = '[data-testid="settings-models"]';

/** The «Моделі зображень» section list, open and drawn, on `studio`. */
export async function openDiffusion<S extends HarnessStudio>(studio: S): Promise<Mounted<S>> {
  const m = await openCatalogTab(studio);
  await until(() => {
    expect(find('[data-testid="diffusion-catalog"]')).not.toBeNull();
  });
  return m;
}

/** The id of the open card, or `''`. */
export const openCard = (): string | undefined => find(SECTION)?.dataset.card;

/** The ids of the catalog rows drawn, in order: the name buttons carry them. */
const rowIds = (): string[] =>
  Array.from(
    document.body.querySelectorAll('[data-diffusion-row]'),
    (button) => button.getAttribute('data-diffusion-row') ?? '',
  );
/** Waits until the list has drawn exactly these rows, in this order. */
export const rowsAre = (ids: readonly string[]): Promise<void> =>
  until(() => {
    expect(rowIds()).toEqual(ids);
  });
/** The row of one model. */
const rowOf = (id: string): HTMLElement => onPage(`[data-testid="diffusion-row-${id}"]`);
/** A part of a row, or null. */
export const maybeInRow = (id: string, testid: string): HTMLElement | null =>
  rowOf(id).querySelector<HTMLElement>(`[data-testid="${testid}"]`);
/** A part of a row; a failure that names it when the row has none. */
export function inRow(id: string, testid: string): HTMLElement {
  const part = maybeInRow(id, testid);
  if (part === null) {
    throw new Error(`the row of ${id} has no ${testid}`);
  }
  return part;
}
/** The trimmed text of a part of a row. */
export const rowText = (id: string, testid: string): string => inRow(id, testid).textContent.trim();

/** Opens the card of a model by pressing its name. */
export async function openModel(id: string): Promise<void> {
  click(onPage(`[data-diffusion-row="${id}"]`));
  await until(() => {
    expect(openCard()).toBe(id);
  });
}
