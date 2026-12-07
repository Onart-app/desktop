import { describe, expect, it } from 'vitest';

import {
  GEMMA_ID,
  GEMMA_REPO,
  QWEN_ID,
  QWEN_REPO,
  gemmaModel,
  llmModel,
  stoppedServer,
} from '../testing/llm-catalog.ts';
import { w } from '../shared/i18n/index.ts';
import { demoLlmStudio } from '../testing/llm-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import {
  cardOf,
  llmRowOf,
  llmRowsDrawn,
  llmWordOf,
  menuLabels,
  openLlm,
  parts,
  rowIds,
  showInstalled,
  type,
  useLlmHarness,
} from './llm-harness.ts';
import { rightClick } from './projects-harness.ts';
import { find, onPage, setHost } from './settings-harness.ts';

import type { LlmInstalled } from '@onart/contracts';
import type { LlmStudio } from '../testing/llm-studio.ts';

useLlmHarness();

/**
 * A studio whose helper is the studio's own hand-placed Qwen, with Gemma (a quant of the catalog's repo, on this PC) beside it; the page of Gemma's repo
 * has its quant here.
 */
function studioWith(models: LlmInstalled[] = [llmModel(), gemmaModel()]): LlmStudio {
  const studio = demoLlmStudio();
  studio.installed = models;
  for (const item of studio.hub.items) {
    item.installed = models.some((model) => model.origin?.repo === item.repo);
  }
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

describe('«Лише встановлені»', () => {
  it('lists the repos with a model here, then the files placed by hand, and no «Інший сервер» card', async () => {
    const studio = studioWith();
    await openLlm(studio);
    // the default list ends with his own files, after the repos
    await llmRowsDrawn(4);
    expect(rowIds().at(-1)).toBe(QWEN_ID);
    await showInstalled(studio);
    await llmRowsDrawn(2);
    expect(rowIds()).toEqual([GEMMA_REPO, QWEN_ID]);
    // the studio itself lists the repos here and his own files
    expect(studio.hubCalls.at(-1)).toMatchObject({ installed: true });
    // the chosen model is not said in the catalog's status
    expect(parts('[data-testid="llm-status"]')).not.toContain('Q6_K');
  });

  it('lets the files placed by hand follow the search', async () => {
    const studio = studioWith();
    await openLlm(studio);
    await llmRowsDrawn(4);
    await showInstalled(studio);
    await llmRowsDrawn(2);
    await type(onPage('[data-testid="catalog-search"]') as HTMLInputElement, 'zzzq');
    await until(() => {
      expect(rowIds()).toEqual([]);
    });
    expect(parts('[data-testid="llm-status"]')).not.toContain('Q6_K');
  });

  it('filters the files placed by hand like any row: one that fits nowhere is left out until «Памʼять» shows all', async () => {
    const studio = studioWith([llmModel(QWEN_ID, { fit: 'none' }), gemmaModel()]);
    await openLlm(studio);
    await llmRowsDrawn(3);
    await showInstalled(studio);
    await until(() => {
      expect(rowIds()).toEqual([GEMMA_REPO]);
    });
  });

  it('lists the file that fits nowhere with the rest once «Памʼять» is on all', async () => {
    localStorage.setItem('onart.llm-hub.filters', JSON.stringify({ memory: 'all' }));
    const studio = studioWith([llmModel(QWEN_ID, { fit: 'none' }), gemmaModel()]);
    await openLlm(studio);
    await llmRowsDrawn(5);
    await showInstalled(studio);
    await until(() => {
      expect(rowIds()).toEqual([GEMMA_REPO, QWEN_ID]);
    });
  });
});

describe('a file placed by hand that the hub names as a quant of a repo', () => {
  /** The user's own `Qwen3.5-4B-Q6_K.gguf` is the Q6_K of the catalog's Qwen repo (the same hash): the hub says so in `here`. */
  function studioWithNamed(): LlmStudio {
    const studio = studioWith();
    const repo = studio.hub.items.find((item) => item.repo === QWEN_REPO);
    const quant = studio.details[QWEN_REPO]?.quants.find((file) => file.label === 'Q6_K');
    if (repo === undefined || quant === undefined) {
      throw new Error('the demo catalog has no Qwen repo');
    }
    repo.installed = true;
    repo.here = [QWEN_ID];
    quant.state = { state: 'present', name: QWEN_ID };
    return studio;
  }

  it("is the repo's card, once: no second card, and a menu", async () => {
    const studio = studioWithNamed();
    await openLlm(studio);
    await showInstalled(studio);
    await llmRowsDrawn(2);
    expect(rowIds().sort()).toEqual([GEMMA_REPO, QWEN_REPO].sort());
    rightClick(llmRowOf(QWEN_REPO));
    await until(() => {
      expect(menuLabels()).toContain(w().common.openFolder);
    });
    // the studio deletes only what it downloaded: nothing of this repo to delete
    expect(menuLabels()).not.toContain(w().common.delete);
  });
});

describe('the status line and the active card', () => {
  it('says why a start failed in the line, and «Спробувати знову» of the card’s menu asks the studio once', async () => {
    const studio = studioWith();
    studio.server = stoppedServer({ state: 'failed', reason: 'unknown-architecture' });
    await openLlm(studio);
    await llmRowsDrawn(4);
    // the state is the line's second group on the whole list too, not only with «Лише встановлені»
    expect(parts('[data-testid="llm-status"]').slice(-2)).toEqual([
      w().web.entities.llm.startFailures.other,
      w().web.entities.llm.startFailures['unknown-architecture'],
    ]);
    await showInstalled(studio);
    await llmRowsDrawn(2);
    expect(llmWordOf(QWEN_ID)).toBe('');
    rightClick(llmRowOf(QWEN_ID));
    await until(() => {
      // the assistant's own model keeps its «Видалити», disabled with the reason as the row's meta
      const { delete: remove, assistantModel } = w().common;
      expect(menuLabels()).toEqual([
        w().common.parameters,
        w().common.retry,
        w().common.openFolder,
        `${remove} ${assistantModel}`,
      ]);
    });
    click(onPage('[data-menu-row]:nth-child(2)'));
    await until(() => {
      expect(studio.restarts).toBe(1);
    });
  });
});

describe("a card's menu", () => {
  it("lists the card's actions on a right click and does what they say", async () => {
    const studio = studioWith();
    await openLlm(studio);
    await llmRowsDrawn(4);
    rightClick(llmRowOf(GEMMA_REPO));
    await until(() => {
      expect(menuLabels()).toEqual([
        w().common.parameters,
        w().common.openFolder,
        w().common.delete,
      ]);
    });
    click(onPage('[data-menu-row]:nth-child(2)'));
    await until(() => {
      expect(studio.opened).toEqual([{ id: GEMMA_ID }]);
    });
  });

  it("opens the repo's page, where «Параметри» of its model are, from the menu", async () => {
    const studio = studioWith();
    await openLlm(studio);
    await llmRowsDrawn(4);
    rightClick(llmRowOf(GEMMA_REPO));
    await until(() => {
      expect(menuLabels()).toHaveLength(3);
    });
    click(onPage('[data-menu-row]:nth-child(1)'));
    await until(() => {
      expect(cardOf()).toBe(GEMMA_REPO);
    });
    await until(() => {
      expect(find('[data-testid="llm-slider-context"]')).not.toBeNull();
    });
  });
});

describe('the list on another device', () => {
  it('reads the cards and the status, with no menu and no folder', async () => {
    setHost('http://192.168.1.20:9240/app/');
    const studio = studioWith();
    await openLlm(studio);
    await llmRowsDrawn(4);
    rightClick(llmRowOf(GEMMA_REPO));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(find('.c-menu')).toBeNull();
    click(llmRowOf(GEMMA_REPO));
    await until(() => {
      expect(cardOf()).toBe(GEMMA_REPO);
    });
    expect(find('[data-testid="llm-folder"]')).toBeNull();
    expect(studio.sets).toEqual([]);
  });
});
