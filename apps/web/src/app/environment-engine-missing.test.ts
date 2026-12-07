import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeEnvironmentStudio } from '../testing/environment-studio.ts';
import { until } from '../testing/until.ts';
import {
  engineMissing,
  firstRunSteps,
  firstRunTitle,
  INSTALLED,
  NO_CARD,
  text,
  toastButton,
  toastStarts,
  useEnvironmentHarness,
  WIZARD_KEY,
  wizardReady,
} from './environment-harness.ts';
import { click } from './gallery-harness.ts';
import { find, onPage, openApp, settingsReady, studioReady } from './settings-harness.ts';

import type { EnvironmentStudio } from '../testing/environment-studio.ts';
import type { Mounted } from './settings-harness.ts';

useEnvironmentHarness();

describe('generating before the engine is installed', () => {
  /** The studio page on a ComfyUI model with a prompt typed. */
  async function ready(studio: EnvironmentStudio): Promise<Mounted<EnvironmentStudio>> {
    const m = await openApp('/', studio);
    await studioReady(m);
    await until(() => {
      expect(find('[data-testid="generate"]')?.textContent).toContain(w().common.generate);
    });
    const prompt = onPage('textarea[placeholder="Опис кадру"]') as HTMLTextAreaElement;
    prompt.value = 'жовте морозиво';
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    return m;
  }

  it('sends nothing, says so, and «Завантажити рушій» opens the first-run window on the engine screen', async () => {
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    const m = await ready(studio);
    await until(() => {
      expect(find('[data-testid="memory"]')).not.toBeNull();
    });
    click(onPage('[data-testid="generate"]'));
    await until(() => {
      expect(toastStarts(engineMissing())).toBe(true);
    });
    expect(studio.gallery.calls.submit).toHaveLength(0);
    expect(toastButton(engineMissing()).textContent).toBe(w().common.engineDownload);
    click(toastButton('Рушій не встановлено'));
    await wizardReady();
    expect(firstRunTitle()).toBe(firstRunSteps().engine.title);
    expect(m.router.currentRoute.value.query.settings).toBeUndefined();
  });

  it('an empty project offers «Завантажити рушій», which opens the first-run window', async () => {
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    studio.gallery.frames = [];
    const m = await openApp('/', studio);
    await studioReady(m);
    await until(() => {
      expect(find('[data-testid="gallery-step-engine"]')).not.toBeNull();
    });
    expect(text('[data-testid="gallery-step-engine"]')).toBe(w().common.engineDownload);
    click(onPage('[data-testid="gallery-step-engine"]'));
    await wizardReady();
    expect(firstRunTitle()).toBe(firstRunSteps().engine.title);
  });

  it('on a PC with no video card, the first run ended for good, the engine-missing toast offers «Підключити сервер», which opens «Хмарні моделі» in one press, never the download', async () => {
    localStorage.setItem(WIZARD_KEY, '1');
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    studio.setHardware(NO_CARD);
    const m = await ready(studio);
    await until(() => {
      expect(find('[data-testid="memory"]')).not.toBeNull();
    });
    click(onPage('[data-testid="generate"]'));
    await until(() => {
      expect(toastStarts(engineMissing())).toBe(true);
    });
    expect(studio.gallery.calls.submit).toHaveLength(0);
    expect(toastButton(engineMissing()).textContent).toBe(w().common.connectServer);
    click(toastButton('Рушій не встановлено'));
    await settingsReady();
    expect(m.router.currentRoute.value.query.settings).toBe('cloud');
    expect(find('[data-testid="first-run-box"]')).toBeNull();
  });

  it('an empty project on a PC with no video card offers «Підключити сервер», which opens «Хмарні моделі»', async () => {
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    studio.setHardware(NO_CARD);
    studio.gallery.frames = [];
    localStorage.setItem(WIZARD_KEY, '1');
    const m = await openApp('/', studio);
    await studioReady(m);
    await until(() => {
      expect(text('[data-testid="gallery-step-engine"]')).toBe(w().common.connectServer);
    });
    click(onPage('[data-testid="gallery-step-engine"]'));
    await settingsReady();
    expect(m.router.currentRoute.value.query.settings).toBe('cloud');
  });

  it('sends the stub model through: it has no engine to wait for', async () => {
    const studio = fakeEnvironmentStudio({ state: 'not-installed' });
    studio.gallery.models = studio.gallery.models.map((model) => ({ ...model, engine: 'stub' }));
    await ready(studio);
    await until(() => {
      expect(find('[data-testid="memory"]')).not.toBeNull();
    });
    click(onPage('[data-testid="generate"]'));
    await until(() => {
      expect(studio.gallery.calls.submit).toHaveLength(1);
    });
  });

  it('sends a ComfyUI model once the engine is installed', async () => {
    const studio = fakeEnvironmentStudio(INSTALLED);
    await ready(studio);
    click(onPage('[data-testid="generate"]'));
    await until(() => {
      expect(studio.gallery.calls.submit).toHaveLength(1);
    });
  });
});
