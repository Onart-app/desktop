import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import {
  GEMMA_ID,
  GEMMA_REPO,
  QWEN_ID,
  gemmaModel,
  llmModel,
  qwenParams,
  stoppedServer,
} from '../testing/llm-catalog.ts';
import { w } from '../shared/i18n/index.ts';
import { demoLlmStudio } from '../testing/llm-studio.ts';
import { click } from './gallery-harness.ts';
import {
  cardOf,
  llmRowOf,
  llmRowsDrawn,
  openLlm,
  pressKey,
  showInstalled,
  useLlmHarness,
} from './llm-harness.ts';
import { atStudio, find, onPage } from './settings-harness.ts';

import type { LlmInstalled } from '@onart/contracts';
import type { LlmStudio } from '../testing/llm-studio.ts';
import { until } from '../testing/until.ts';

useLlmHarness();

function studioWith(models: LlmInstalled[] = [llmModel(), gemmaModel()]): LlmStudio {
  const studio = demoLlmStudio();
  studio.installed = models;
  for (const item of studio.hub.items) {
    item.installed = models.some((model) => model.origin?.repo === item.repo);
  }
  // Gemma's quant is on this PC, so the page of its repo is an installed model's
  const quant = studio.details[GEMMA_REPO]?.quants[0];
  if (quant !== undefined) {
    quant.state = { state: 'present', name: GEMMA_ID };
  }
  studio.settings = {
    ...studio.settings,
    llm: { ...studio.settings.llm, source: 'studio', local: { active: QWEN_ID, models: {} } },
  };
  studio.server = stoppedServer();
  return studio;
}

/** The section on «Лише встановлені», the page of the file placed by hand `id` open, with «Налаштувати» pressed for `params` (the page of a repo has its own). */
async function openCard(studio: LlmStudio, id: string, tab: 'overview' | 'params' = 'params') {
  const m = await openLlm(studio);
  await showInstalled(studio);
  await llmRowsDrawn(2);
  click(llmRowOf(id));
  await until(() => {
    expect(cardOf()).toBe(id);
  });
  if (tab === 'params') {
    click(onPage('[data-testid="llm-configure"]'));
    await until(() => {
      expect(find('[data-testid="llm-slider-temperature"]')).not.toBeNull();
    });
  }
  return m;
}

/** A key on the slider `key`, as the keyboard sends it. */
const slider = (key: string): HTMLElement => onPage(`[data-testid="llm-slider-${key}"]`);
const valueOf = (key: string): string | null => slider(key).getAttribute('aria-valuenow');

describe('the page of a model on this PC', () => {
  it('has no tabs, opens its parameters through «Налаштувати», and Esc leaves them, then the page, before the window does', async () => {
    const m = await openCard(studioWith(), QWEN_ID, 'overview');
    expect(find('[data-testid="llm-card"] [role="group"][data-testid$="-tabs"]')).toBeNull();
    expect(find('[data-testid="llm-slider-temperature"]')).toBeNull();
    click(onPage('[data-testid="llm-configure"]'));
    await until(() => {
      expect(find('[data-testid="llm-slider-temperature"]')).not.toBeNull();
    });
    pressKey('Escape');
    await until(() => {
      expect(find('[data-testid="llm-slider-temperature"]')).toBeNull();
    });
    expect(cardOf()).toBe(QWEN_ID);
    pressKey('Escape', document.activeElement);
    await until(() => {
      expect(cardOf()).toBe('');
    });
    expect(m.router.currentRoute.value.query.settings).toBe('local-models');
    pressKey('Escape', document.activeElement);
    await atStudio(m);
  });
});

describe('«Параметри»', () => {
  it('sends only the slider that moved, 300 ms after the last move, and the next ✦ needs no restart', async () => {
    const studio = studioWith();
    await openCard(studio, QWEN_ID);
    // the 300 ms wait runs on a fake clock: a loaded PC never stretches the test's own 100 ms past it
    vi.useFakeTimers();
    const temperature = slider('temperature');
    temperature.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true }),
    );
    await nextTick();
    temperature.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true }),
    );
    await until(() => {
      expect(valueOf('temperature')).toBe('0.8');
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(studio.sets).toEqual([]);
    await until(() => {
      expect(studio.sets).toEqual([{ local: { models: { [QWEN_ID]: { temperature: 0.8 } } } }]);
    });
    // the studio keeps the departure
    expect(studio.installed[0]?.overrides).toEqual({ temperature: 0.8 });
    expect(studio.restarts).toBe(0);
  });

  it('returns to the recommended value on Backspace, and the studio drops the override', async () => {
    const own = llmModel(QWEN_ID, {
      overrides: { topK: 40 },
      effective: qwenParams({ topK: 40 }),
    });
    const studio = studioWith([own, gemmaModel()]);
    studio.settings = {
      ...studio.settings,
      llm: {
        ...studio.settings.llm,
        local: { active: QWEN_ID, models: { [QWEN_ID]: { topK: 40 } } },
      },
    };
    await openCard(studio, QWEN_ID);
    expect(valueOf('topK')).toBe('40');
    slider('topK').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', bubbles: true }),
    );
    await until(() => {
      expect(valueOf('topK')).toBe('20');
    });
    await until(() => {
      expect(studio.sets).toEqual([{ local: { models: { [QWEN_ID]: { topK: 20 } } } }]);
    });
    expect(studio.installed[0]?.overrides).toEqual({});
    expect(studio.settings.llm.local?.models).toEqual({});
  });

  it('moves the context between its stops and sends it alone once the move settles', async () => {
    const studio = studioWith();
    await openCard(studio, QWEN_ID);
    vi.useFakeTimers();
    expect(valueOf('context')).toBe('8');
    slider('context').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true }),
    );
    await until(() => {
      expect(valueOf('context')).toBe('16');
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(studio.sets).toEqual([]);
    await until(() => {
      expect(studio.sets).toEqual([{ local: { models: { [QWEN_ID]: { context: 16_384 } } } }]);
    });
  });

  it('toasts a value the studio refused and puts the models back', async () => {
    const studio = studioWith();
    await openCard(studio, QWEN_ID);
    const topPBefore = slider('topP').getAttribute('aria-valuenow');
    studio.failNextSet({ message: 'boom', code: 'INTERNAL' });
    slider('topP').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', bubbles: true }),
    );
    await until(() => {
      expect(document.body.textContent).toContain(w().web.widgets.cSettingsLlm.paramsNotSaved);
    });
    // the slider comes back to the value in force
    await until(() => {
      expect(slider('topP').getAttribute('aria-valuenow')).toBe(topPBefore);
    });
  });

  it('sends a move still waiting when the card closes', async () => {
    const studio = studioWith();
    await openCard(studio, QWEN_ID);
    slider('temperature').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true }),
    );
    click(onPage('[data-testid="llm-back"]'));
    await until(() => {
      expect(studio.sets).toHaveLength(1);
    });
  });
});
