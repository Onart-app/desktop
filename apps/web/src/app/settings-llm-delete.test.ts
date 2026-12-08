import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { graftDeletes } from '../testing/delete-studio.ts';
import { fakeLlmTask } from '../testing/fake-queue.ts';
import {
  GEMMA_ID,
  GEMMA_REPO,
  QWEN_ID,
  gemmaModel,
  llmModel,
  llmRepo,
  mib,
  stoppedServer,
} from '../testing/llm-catalog.ts';
import { demoLlmStudio } from '../testing/llm-studio.ts';
import { until } from '../testing/until.ts';
import { toastButton, toasts } from './environment-harness.ts';
import { click } from './gallery-harness.ts';
import {
  llmRowOf,
  llmRowsDrawn,
  menuLabels,
  openLlm,
  rowIds,
  showInstalled,
  textAt,
  useLlmHarness,
} from './llm-harness.ts';
import { rightClick } from './projects-harness.ts';
import { onPage } from './settings-harness.ts';

import type { LlmStudio } from '../testing/llm-studio.ts';

useLlmHarness();

/** The repos of the catalog that have a model here are the ones the list calls installed. */
function syncInstalled(studio: LlmStudio): void {
  for (const item of studio.hub.items) {
    item.installed = studio.installed.some((model) => model.origin?.repo === item.repo);
  }
}

/** A studio whose helper is the studio's own Qwen (placed by hand), with Gemma beside it, and `llm.delete` / `llm.undoDelete` that take Gemma out of the lists and put it back. */
function studioWithDeletes() {
  const studio = demoLlmStudio();
  studio.installed = [llmModel(), gemmaModel()];
  syncInstalled(studio);
  studio.settings = {
    ...studio.settings,
    llm: { ...studio.settings.llm, source: 'studio', local: { active: QWEN_ID, models: {} } },
  };
  studio.server = stoppedServer();
  const before = studio.installed;
  const log = graftDeletes(studio.gallery.studio, 'llm', {
    deleted: (input: { id: string }) => {
      studio.installed = before.filter((model) => model.id !== input.id);
      syncInstalled(studio);
      studio.emitHub('installed');
    },
    undone: () => {
      studio.installed = before;
      syncInstalled(studio);
      studio.emitHub('installed');
    },
  });
  return { studio, log };
}

describe('«Видалити» in the context menu of a card of a model on this PC', () => {
  it('deletes at once, toasts «Модель видалено» and «Скасувати» brings the model back', async () => {
    const { studio, log } = studioWithDeletes();
    await openLlm(studio);
    await showInstalled(studio);
    await llmRowsDrawn(2);
    rightClick(llmRowOf(GEMMA_REPO));
    await until(() => {
      expect(menuLabels()).toEqual([
        w().common.parameters,
        w().common.openFolder,
        w().common.delete,
      ]);
    });
    click(onPage('[data-menu-row]:nth-child(3)'));
    await until(() => {
      expect(log.deletes).toEqual([{ id: GEMMA_ID }]);
      expect(rowIds()).toEqual([QWEN_ID]);
    });
    expect(toasts()).toContain(`${w().web.features.modelDelete.modelDeleted}${w().common.undo}`);
    click(toastButton('Модель видалено'));
    await until(() => {
      expect(log.undone).toEqual(['hold_0000000000000001']);
      expect(rowIds()).toEqual([GEMMA_REPO, QWEN_ID]);
    });
  });

  it('offers «Видалити» for a hand-placed model too', async () => {
    const { studio, log } = studioWithDeletes();
    studio.installed = [llmModel(), gemmaModel({ origin: undefined })];
    syncInstalled(studio);
    await openLlm(studio);
    await showInstalled(studio);
    await llmRowsDrawn(2);
    rightClick(llmRowOf(GEMMA_ID));
    await until(() => {
      expect(menuLabels().at(-1)).toBe(w().common.delete);
    });
    click(onPage('[data-menu-row]:nth-child(3)'));
    await until(() => {
      expect(log.deletes).toEqual([{ id: GEMMA_ID }]);
    });
  });

  it("works on the helper's own model too", async () => {
    const { studio, log } = studioWithDeletes();
    // a helper the studio downloaded; a hand-placed one has no «Видалити» to disable
    const helper = 'hf/acme/helper-GGUF/helper-Q4_K_M.gguf';
    studio.installed = [
      llmModel(helper, {
        origin: {
          repo: 'acme/helper-GGUF',
          revision: 'a'.repeat(40),
          url: 'https://huggingface.co/acme/helper-GGUF',
        },
      }),
      gemmaModel(),
    ];
    studio.hub.items = [...studio.hub.items, llmRepo('acme/helper-GGUF', { name: 'helper-GGUF' })];
    syncInstalled(studio);
    studio.settings = {
      ...studio.settings,
      llm: { ...studio.settings.llm, local: { active: helper, models: {} } },
    };
    await openLlm(studio);
    await llmRowsDrawn(4);
    rightClick(llmRowOf('acme/helper-GGUF'));
    await until(() => {
      expect(menuLabels().at(-1)).toBe(w().common.delete);
    });
    click(onPage('[data-menu-row]:last-child'));
    await until(() => {
      expect(log.deletes).toEqual([{ id: helper }]);
    });
  });

  it('says once what stayed because another model needs it, until the delete is undone', async () => {
    const { studio, log } = studioWithDeletes();
    const kept = w().web.features.modelDelete.keptShared(1, 'Gemma 4 E4B');
    log.answer = {
      kept: [{ name: 'mmproj-gemma.gguf', by: ['Gemma 4 E4B'], why: 'shared' }],
    };
    await openLlm(studio);
    await llmRowsDrawn(4);
    rightClick(llmRowOf(GEMMA_REPO));
    await until(() => {
      expect(menuLabels()).toHaveLength(3);
    });
    click(onPage('[data-menu-row]:nth-child(3)'));
    await until(() => {
      expect(textAt('[data-testid="llm-status"]')).toContain(kept);
    });
    click(toastButton('Модель видалено'));
    await until(() => {
      expect(textAt('[data-testid="llm-status"]')).not.toContain(kept);
    });
  });
});

describe('«Видалити» in a line of the model page', () => {
  const PROJECTOR_ID = `hf/${GEMMA_REPO}/mmproj-F16.gguf`;

  it('puts the vision file that is here in «Завантажені», deletes it alone with force and «Скасувати» brings it back', async () => {
    const { studio, log } = studioWithDeletes();
    const detail = studio.details[GEMMA_REPO];
    const quant = detail?.quants[0];
    const projector = detail?.projectors[0];
    if (quant === undefined || projector === undefined) {
      throw new Error('the demo catalog has no Gemma quant and projector');
    }
    quant.state = { state: 'present', name: GEMMA_ID };
    projector.state = { state: 'present', name: PROJECTOR_ID };
    await openLlm(studio);
    await llmRowsDrawn(4);
    click(llmRowOf(GEMMA_REPO));
    await until(() => {
      expect(onPage('[data-testid="llm-downloaded"]').querySelectorAll('li')).toHaveLength(2);
    });
    click(
      onPage(
        `[data-testid="llm-projector-file-${projector.path}"] [data-testid="llm-projector-file-delete"]`,
      ),
    );
    await until(() => {
      expect(log.deletes).toEqual([{ id: PROJECTOR_ID, force: true }]);
    });
    click(toastButton('Файл видалено'));
    await until(() => {
      expect(log.undone).toEqual(['hold_0000000000000001']);
    });
  });
});

/** A studio whose assistant runs Gemma's Q6_K, with Gemma's Q4_K_M beside it (`q6Id` is the installed id of the first). */
function gemmaWithTwoQuants() {
  const { studio } = studioWithDeletes();
  const q6Id = `hf/${GEMMA_REPO}/gemma-Q6_K.gguf`;
  studio.installed = [
    llmModel(),
    gemmaModel(),
    gemmaModel({ id: q6Id, quant: 'Q6_K', bytes: mib(5000) }),
  ];
  studio.settings = {
    ...studio.settings,
    llm: { ...studio.settings.llm, local: { active: q6Id, models: {} } },
  };
  const [q6, q4] = studio.details[GEMMA_REPO]?.quants ?? [];
  if (q6 === undefined || q4 === undefined) {
    throw new Error('the demo catalog has no two Gemma quants');
  }
  q6.state = { state: 'present', name: q6Id };
  q4.state = { state: 'present', name: GEMMA_ID };
  return { studio, q6, q4, q6Id };
}

/** Opens the page of Gemma over `studio`'s list. */
async function openGemmaPage(studio: LlmStudio): Promise<void> {
  await openLlm(studio);
  await llmRowsDrawn(4);
  click(llmRowOf(GEMMA_REPO));
}

describe('the quant a model runs, picked on its page', () => {
  it('writes the model’s quant, kept beside the assistant’s file so it outlives a switch of the assistant, in one settings.set', async () => {
    const { studio, q4 } = gemmaWithTwoQuants();
    await openGemmaPage(studio);
    const row = (): HTMLElement => onPage(`[data-testid="llm-file-${q4.path}"]`);
    await until(() => {
      expect(row().getAttribute('aria-checked')).toBe('false');
    });
    studio.sets.length = 0;

    click(row());

    await until(() => {
      expect(studio.sets).toEqual([
        { local: { quants: { [GEMMA_REPO]: GEMMA_ID }, active: GEMMA_ID } },
      ]);
    });
  });

  it('disables the trash of the quant a call of the assistant runs on, with what the assistant does, and no other', async () => {
    const { studio, q6, q4, q6Id } = gemmaWithTwoQuants();
    const { queue } = studio.gallery.studio.status;
    studio.gallery.studio.status.queue = { ...queue, llm: [fakeLlmTask({ state: 'running' })] };
    studio.server = stoppedServer({ state: 'ready', model: q6Id });
    await openGemmaPage(studio);
    const trash = (path: string): HTMLElement =>
      onPage(`[data-testid="llm-file-${path}"] [data-testid="llm-file-delete"]`);

    await until(() => {
      expect(trash(q6.path).getAttribute('aria-disabled')).toBe('true');
    });
    expect(trash(q4.path).getAttribute('aria-disabled')).toBeNull();
  });
});
