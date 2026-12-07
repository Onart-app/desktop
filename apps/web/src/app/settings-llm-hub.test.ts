import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { QWEN_QUANT, QWEN_REPO as QWEN, llmRepo, mib } from '../testing/llm-catalog.ts';
import { demoLlmStudio as studioWith } from '../testing/llm-studio.ts';
import { pastSettle } from '../testing/settle.ts';
import { until } from '../testing/until.ts';
import { toastButton, toasts } from './environment-harness.ts';
import { click } from './gallery-harness.ts';
import {
  cardOf,
  llmInRow,
  llmRowOf,
  llmRowsDrawn,
  llmWordOf,
  maybeInRow,
  openLlm,
  parts,
  textAt,
  type,
  useLlmHarness,
} from './llm-harness.ts';
import { find, onPage, setHost } from './settings-harness.ts';

useLlmHarness();

describe('the list on the one catalog head', () => {
  it('picks a sort from the sort button’s menu, asking the studio for each', async () => {
    const studio = studioWith();
    await openLlm(studio);
    await llmRowsDrawn(3);
    for (const [sort, word] of [
      ['popular', 'Популярні'],
      ['liked', 'Вподобані'],
      ['new', 'Нові'],
    ] as const) {
      click(onPage('[data-testid="catalog-sort"]'));
      await until(() => {
        const row = [...document.body.querySelectorAll('.c-menu__item')].find(
          (one) => one.textContent.trim() === word,
        );
        if (row === undefined) throw new Error(`the sort ${word} is not in the menu`);
        click(row);
      });
      await until(() => {
        expect(studio.hubCalls.at(-1)).toMatchObject({ sort });
      });
    }
  });

  it("removes a field's tag with its × and asks for the counts of the filter in force", async () => {
    const studio = studioWith();
    localStorage.setItem('onart.llm-hub.filters', JSON.stringify({ memory: 'all' }));
    await openLlm(studio);
    await llmRowsDrawn(4);
    expect(studio.hubCalls.at(-1)?.filters).toEqual({ memory: 'all' });
    click(onPage('[data-testid="catalog-tag-memory"] button'));
    await until(() => {
      expect(studio.hubCalls.at(-1)?.filters).toEqual({});
    });
    await llmRowsDrawn(3);
    click(onPage('[data-testid="catalog-filter"]'));
    await until(() => {
      expect(studio.facetCalls.length).toBeGreaterThan(0);
    });
    expect(studio.facetCalls.at(-1)).toMatchObject({ filters: {}, installed: false });
  });

  it('asks the studio for the toggle «Лише встановлені» and does not keep it in the browser', async () => {
    const studio = studioWith();
    await openLlm(studio);
    await llmRowsDrawn(3);
    click(onPage('[data-testid="catalog-installed"]'));
    await until(() => {
      expect(studio.hubCalls.at(-1)).toMatchObject({ installed: true });
    });
    expect(localStorage.getItem('onart.llm-hub.filters') ?? '{}').not.toContain('installed');
  });
});

describe('the wide search', () => {
  it('offers the search over all of Hugging Face in the empty list for three characters and asks the studio once', async () => {
    const studio = studioWith();
    studio.searches.zzzmodel = [
      llmRepo('x/zzzmodel-4B-GGUF', { trusted: false, name: 'zzzmodel-4B-GGUF' }),
      llmRepo('y/zzzmodel-9B-GGUF', { trusted: false, name: 'zzzmodel-9B-GGUF' }),
    ];
    await openLlm(studio);
    await llmRowsDrawn(3);
    // the list holds rows: nothing is offered
    await type(onPage('[data-testid="catalog-search"]') as HTMLInputElement, 'gemma');
    await until(() => {
      expect(studio.hubCalls.at(-1)).toMatchObject({ narrow: 'gemma' });
    });
    expect(find('[data-testid="llm-wide"]')).toBeNull();
    // nothing in the catalog is called so: the empty list offers the wide search
    await type(onPage('[data-testid="catalog-search"]') as HTMLInputElement, 'zzz');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(studio.hubCalls.filter((call) => call.search !== undefined)).toEqual([]);
    await type(onPage('[data-testid="catalog-search"]') as HTMLInputElement, 'zzzmodel');
    await until(() => {
      expect(textAt('[data-testid="llm-wide"]')).toBe(w().web.shared.ui.hub.searchAll('zzzmodel'));
    });
    click(onPage('[data-testid="llm-wide"]'));
    await until(() => {
      expect(studio.hubCalls.filter((call) => call.search !== undefined)).toEqual([
        expect.objectContaining({ search: 'zzzmodel', narrow: '' }),
      ]);
    });
    await llmRowsDrawn(2);
    expect(parts('[data-testid="llm-status"]')[0]).toBe(w().web.shared.lib.hubWords.wideSearch);
  });
});

describe('downloading from the list', () => {
  it('queues the recommended quant, shows the word and the cancel, then the white check, and toasts only off screen', async () => {
    const studio = studioWith();
    await openLlm(studio);
    await llmRowsDrawn(3);
    click(llmInRow(QWEN, 'llm-download'));
    await until(() => {
      expect(studio.downloads).toEqual([{ repo: QWEN, path: QWEN_QUANT }]);
      expect(llmWordOf(QWEN)).toBe(w().web.entities.modelFiles.state.queued);
    });
    expect(maybeInRow(QWEN, 'llm-cancel')).not.toBeNull();
    studio.progress(QWEN, QWEN_QUANT, Math.round(mib(3300) * 0.42));
    await until(() => {
      expect(llmWordOf(QWEN)).toBe('42%');
    });
    studio.finish(QWEN, QWEN_QUANT);
    await until(() => {
      expect(maybeInRow(QWEN, 'llm-installed')).not.toBeNull();
    });
    expect(llmWordOf(QWEN)).toBe('');
    // the section is on screen: the white check is the feedback, there is no toast
    expect(toasts()).toEqual([]);
    // the model is installed, never made the helper
    expect(studio.sets).toEqual([]);
  });

  it('toasts «Модель завантажено» when the section is off screen, and not for a projector alone', async () => {
    const studio = studioWith();
    const m = await openLlm(studio);
    await llmRowsDrawn(3);
    await m.router.replace({ query: {} });
    await until(() => {
      expect(find('[data-testid="settings-llm"]')).toBeNull();
    });
    studio.finish(QWEN, 'mmproj-F16.gguf');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(toasts()).toEqual([]);
    studio.finish(QWEN, QWEN_QUANT);
    await until(() => {
      expect(toasts()).toContain(w().web.app.llmDownloaded);
    });
  });

  it('stops a download with an undo that queues it again', async () => {
    const studio = studioWith();
    await openLlm(studio);
    await llmRowsDrawn(3);
    click(llmInRow(QWEN, 'llm-download'));
    await until(() => {
      expect(maybeInRow(QWEN, 'llm-cancel')).not.toBeNull();
    });
    pastSettle();
    click(llmInRow(QWEN, 'llm-cancel'));
    await until(() => {
      expect(studio.cancels).toEqual([{ repo: QWEN, path: QWEN_QUANT }]);
      expect(toasts()).toContain(`${w().web.entities.downloads.stopped}${w().common.undo}`);
      expect(maybeInRow(QWEN, 'llm-download')).not.toBeNull();
    });
    click(toastButton('Завантаження зупинено'));
    await until(() => {
      expect(studio.downloads).toHaveLength(2);
      expect(llmWordOf(QWEN)).toBe(w().web.entities.modelFiles.state.queued);
    });
  });

  it('keeps the download of a phone refused while the right «Моделі» is off: the press sends nothing, and the page still reads the quants', async () => {
    setHost('http://192.168.1.20:9240/app/');
    const studio = studioWith();
    await openLlm(studio);
    await llmRowsDrawn(3);
    const button = maybeInRow(QWEN, 'llm-download');
    expect(button?.getAttribute('aria-disabled')).toBe('true');
    if (button !== null) {
      click(button);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(studio.downloads).toHaveLength(0);
    click(llmRowOf(QWEN));
    await until(() => {
      expect(cardOf()).toBe(QWEN);
    });
    await until(() => {
      expect(find('[data-testid="llm-files"]')).not.toBeNull();
    });
    expect(find('[data-testid="llm-file-download"]')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('lets a phone download from the list once the right «Моделі» is on', async () => {
    setHost('http://192.168.1.20:9240/app/');
    const studio = studioWith();
    studio.settings = {
      ...studio.settings,
      remote: {
        rights: { generate: true, models: true, engine: false, settings: false, destroy: false },
      },
    };
    await openLlm(studio);
    await llmRowsDrawn(3);
    const button = maybeInRow(QWEN, 'llm-download');
    expect(button?.getAttribute('aria-disabled')).toBeNull();
    if (button !== null) {
      click(button);
    }
    await until(() => {
      expect(studio.downloads).toHaveLength(1);
    });
  });
});
