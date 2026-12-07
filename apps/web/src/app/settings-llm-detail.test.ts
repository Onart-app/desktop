import { describe, expect, it } from 'vitest';

import {
  GEMMA_ID,
  GEMMA_REPO as GEMMA,
  QWEN_Q4,
  QWEN_REPO as QWEN,
  gemmaModel,
  llmFile,
  mib,
} from '../testing/llm-catalog.ts';
import { w } from '../shared/i18n/index.ts';
import { demoLlmStudio as studioWith } from '../testing/llm-studio.ts';
import { click } from './gallery-harness.ts';
import { cardOf, openLlm, llmRowOf, llmRowsDrawn, useLlmHarness } from './llm-harness.ts';
import { find, onPage } from './settings-harness.ts';
import { pastSettle } from '../testing/settle.ts';

import type { LlmStudio } from '../testing/llm-studio.ts';
import { until } from '../testing/until.ts';

useLlmHarness();

/** The download button inside the row `row` of a card's files. */
function downloadIn(row: HTMLElement): HTMLElement {
  const found = row.querySelector<HTMLElement>('[data-testid$="file-download"]');
  if (found === null) {
    throw new Error('the row has no download button');
  }
  return found;
}

describe('the card of a repo', () => {
  async function openRepo(studio: LlmStudio, repo = QWEN) {
    const m = await openLlm(studio);
    await llmRowsDrawn(3);
    click(llmRowOf(repo));
    await until(() => {
      expect(find('[data-testid="llm-files"]')).not.toBeNull();
    });
    return m;
  }

  it('downloads a quant and a projector from the card', async () => {
    const studio = studioWith();
    await openRepo(studio);
    const q4 = onPage(`[data-testid="llm-file-${QWEN_Q4}"]`);
    // a file's button drops a press within 400 ms of its state's change, by the clock; the test moves the clock past it
    pastSettle();
    click(downloadIn(q4));
    await until(() => {
      expect(studio.downloads).toEqual([{ repo: QWEN, path: QWEN_Q4 }]);
    });
    await until(() => {
      expect(onPage(`[data-testid="llm-file-${QWEN_Q4}"]`).textContent).toContain(
        w().web.entities.modelFiles.state.queued,
      );
    });
    studio.progress(QWEN, QWEN_Q4, mib(1250));
    await until(() => {
      expect(onPage(`[data-testid="llm-file-${QWEN_Q4}"]`).textContent).toContain('50%');
    });
    pastSettle();
    click(
      onPage(
        '[data-testid="llm-projector-file-mmproj-F16.gguf"] [data-testid="llm-projector-file-download"]',
      ),
    );
    await until(() => {
      expect(studio.downloads.at(-1)).toEqual({ repo: QWEN, path: 'mmproj-F16.gguf' });
    });
  });

  it('lists several projectors as a choice: a press on one that is here makes it the one the repo’s model runs with', async () => {
    const studio = studioWith();
    const detail = studio.details[GEMMA];
    const quant = detail?.quants[0];
    if (detail === undefined || quant === undefined) {
      throw new Error('the demo catalog has no Gemma card');
    }
    quant.state = { state: 'present', name: GEMMA_ID };
    const here = (name: string) => ({ state: 'present' as const, name: `hf/${GEMMA}/${name}` });
    detail.projectors = [
      llmFile('mmproj-F16.gguf', {
        role: 'projector',
        label: 'F16',
        recommended: true,
        state: here('mmproj-F16.gguf'),
      }),
      llmFile('mmproj-Q8_0.gguf', {
        role: 'projector',
        label: 'Q8_0',
        state: here('mmproj-Q8_0.gguf'),
      }),
    ];
    studio.installed = [gemmaModel({ projector: { name: 'mmproj-F16.gguf', bytes: 1 } })];
    await openRepo(studio, GEMMA);
    click(onPage('[data-testid="llm-projector-file-mmproj-Q8_0.gguf"]'));
    await until(() => {
      expect(studio.sets.at(-1)).toEqual({
        local: { models: { [GEMMA_ID]: { projector: 'mmproj-Q8_0.gguf' } } },
      });
    });
    expect(
      onPage('[data-testid="llm-projector-file-mmproj-F16.gguf"]').getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('comes back with ← and with Esc, to the row it came from', async () => {
    const m = await openRepo(studioWith(), GEMMA);
    click(onPage('[data-testid="llm-back"]'));
    await until(() => {
      expect(cardOf()).toBe('');
    });
    expect(document.activeElement?.getAttribute('data-llm-row')).toBe(GEMMA);
    click(llmRowOf(GEMMA));
    await until(() => {
      expect(cardOf()).toBe(GEMMA);
    });
    onPage('[data-testid="llm-detail"]').dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    await until(() => {
      expect(cardOf()).toBe('');
    });
    expect(m.router.currentRoute.value.query.settings).toBe('local-models');
  });
});
