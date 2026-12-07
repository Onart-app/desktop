import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeLlmStudio } from '../testing/llm-studio.ts';
import { click } from './gallery-harness.ts';
import { useLlmHarness } from './llm-harness.ts';
import { find, onPage, openApp, setHost } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useLlmHarness();

/** What the studio throws when its own llama-server cannot answer. */
const unavailable = (reason: string): Error =>
  Object.assign(new Error('The LLM server did not answer'), {
    code: 'LLM_UNAVAILABLE',
    data: { reason },
  });

/** The studio page, the prompt typed and ✦ pressed on a studio whose helper fails with `error`. */
async function pressHelper(error: Error) {
  const studio = fakeLlmStudio();
  studio.params.correction = () => Promise.reject(error);
  const m = await openApp('/', studio);
  await until(() => {
    expect(find('.c-correction-row')).not.toBeNull();
  });
  const field = onPage('[data-testid="prompt"] textarea, textarea') as HTMLTextAreaElement;
  field.value = 'cat';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  const fix = w().web.widgets.cParamsPanel.helper.doLabel({
    create: false,
    negative: false,
    departed: '',
  });
  await until(() => {
    expect(onPage(`.c-correction-row [aria-label="${fix}"]`).getAttribute('aria-label')).toBe(fix);
  });
  click(onPage(`.c-correction-row [aria-label="${fix}"]`));
  return m;
}

const toast = (): string => document.body.querySelector('.c-toast__text')?.textContent ?? '';

describe("a ✦ that cannot be answered by the studio's own model", () => {
  it("says a missing helper model in words and the toast's «Асистент» opens the section", async () => {
    const m = await pressHelper(unavailable('no-model'));
    await until(() => {
      expect(toast()).toBe(w().web.features.compose.helper.noModel);
    });
    click(onPage('.c-toast__undo'));
    await until(() => {
      expect(m.router.currentRoute.value.query.settings).toBe('local-models');
    });
  });

  it('has no «Асистент» button from another device, where the section changes nothing', async () => {
    setHost('http://192.168.1.7:3000/');
    await pressHelper(unavailable('no-model'));
    await until(() => {
      expect(toast()).toBe(w().common.withPcOnly(w().web.features.compose.helper.noModel));
    });
    expect(find('.c-toast__undo')).toBeNull();
  });
});
