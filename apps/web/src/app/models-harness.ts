import { afterEach, beforeEach, expect, vi } from 'vitest';

import { until } from '../testing/until.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { click, stubScrollArea } from './gallery-harness.ts';
import { cleanupApps, find, onPage, openApp, setWidth, settingsReady } from './settings-harness.ts';

import type { HarnessStudio, Mounted } from './settings-harness.ts';

export { toastButton, toasts } from './environment-harness.ts';

/** The section's root, and the model page's «Файли» block. */
const SECTION = '[data-testid="settings-models"]';
/** The model whose page the tests open (the demo catalog's Qwen-Image). */
const QWEN_ID = 'qwen-image-2.1';
const FILES = '[data-testid="diffusion-files"]';

/** Registers the hooks every test of the «Моделі зображень» section needs: the desktop width, a clean page after. */
export function useModelsHarness(): void {
  beforeEach(() => {
    stubScrollArea();
    setWidth(1440);
  });
  afterEach(() => {
    cleanupApps();
    clearToasts();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    localStorage.clear();
  });
}

/** The section on «Каталог», its first tab, open and drawn, on `studio`. */
export async function openCatalogTab<S extends HarnessStudio>(studio: S): Promise<Mounted<S>> {
  const m = await openApp('/settings/models', studio);
  await settingsReady();
  await until(() => {
    expect(find(SECTION)).not.toBeNull();
  });
  return m;
}

/**
 * The page of the Qwen model, open and drawn, on `studio`: the files, the variants and the GPU / CPU switch live there since the section lost its «Встановлені»
 * view. The section opens on the list; this presses the model's row.
 */
export async function openSection<S extends HarnessStudio>(studio: S): Promise<Mounted<S>> {
  // the memory select reads «Усі», so a model that does not fit the card is listed too
  localStorage.setItem('onart.diffusion.filters', JSON.stringify({ memory: 'all' }));
  const m = await openCatalogTab(studio);
  await until(() => {
    expect(find(`[data-diffusion-row="${QWEN_ID}"]`)).not.toBeNull();
  });
  click(onPage(`[data-diffusion-row="${QWEN_ID}"]`));
  await until(() => {
    expect(find(FILES)).not.toBeNull();
  });
  return m;
}

/**
 * The row of one file on the page: the `variant` of `role`'s files when named, else the one the role loads (the checked row of a choice,
 * or the role's only row).
 */
export const fileRow = (role: string, variant?: string): HTMLElement => {
  const rows = `[data-testid^="diffusion-card-file-${QWEN_ID}/${role}/${variant ?? ''}"]`;
  return variant === undefined
    ? (find(`${rows}[aria-checked="true"]`) ?? onPage(rows))
    : onPage(rows);
};
