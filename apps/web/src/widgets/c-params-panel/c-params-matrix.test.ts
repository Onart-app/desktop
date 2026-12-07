import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { useActStore } from '../../shared/lib/index.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { cleanUp, countField, mountReady, pressGenerate, typePrompt } from './test-harness.ts';

afterEach(cleanUp);

const confirmDialog = (): Element | null => document.body.querySelector('[role="alertdialog"]');

const button = (wrapper: Awaited<ReturnType<typeof mountReady>>['wrapper']) =>
  wrapper.get('[data-testid="generate"]');

describe('a matrix prompt', () => {
  it('says the frames in all on the button and sends one request per combination on one set of seeds, as one act', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    await typePrompt(wrapper, 'a {red|blue} {cube|ball}');
    await countField(wrapper).setValue('3');
    expect(button(wrapper).text()).toContain('×12');

    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(4);
    });

    expect(studio.submitted.map((request) => request.prompt)).toEqual([
      'a red cube',
      'a red ball',
      'a blue cube',
      'a blue ball',
    ]);
    const seeds = studio.submitted.map((request) => request.seeds);
    expect(Array.isArray(seeds[0])).toBe(true);
    expect(seeds[0]).toHaveLength(3);
    expect(new Set(seeds.map((one) => JSON.stringify(one))).size).toBe(1);
    // one row of the history for the whole act: one Ctrl+Z takes it back
    expect(
      useActStore()
        .rows.map((row) => row.label)
        .filter((label) => label.startsWith(w().common.generation)),
    ).toEqual([`${w().common.generation}: ${w().web.shared.lib.plural.framesWord(4)}`]);
  });

  it('keeps a prompt with plain braces as it is, one request with the count the studio draws', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    await typePrompt(wrapper, 'a {cube} and {"k": 1}');
    expect(button(wrapper).text()).toContain('×2');

    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({
      prompt: 'a {cube} and {"k": 1}',
      seeds: { count: 2 },
    });
  });

  it('sends nothing when a combination would have no text', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    await typePrompt(wrapper, '{red|}');

    pressGenerate();
    await flushPromises();
    expect(studio.submitted).toEqual([]);
  });

  it('asks once with the count above 64 frames: no answer sends nothing, «Запустити» sends the whole act', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    await typePrompt(wrapper, '{a|b|c|d} {e|f|g|h} {i|j}');
    await countField(wrapper).setValue('3');
    await nextTick();

    expect(button(wrapper).attributes('disabled')).toBeUndefined();
    pressGenerate();
    await until(() => {
      expect(confirmDialog()?.textContent).toContain(w().web.features.compose.matrixQuestion(96));
    });
    expect(studio.submitted).toEqual([]);

    // «Скасувати»: nothing goes
    document.body.querySelector<HTMLElement>('[data-confirm-initial]')?.click();
    await flushPromises();
    expect(confirmDialog()).toBeNull();
    expect(studio.submitted).toEqual([]);

    pressGenerate();
    await until(() => {
      expect(confirmDialog()).not.toBeNull();
    });
    document.body.querySelector<HTMLElement>('[data-testid="confirm-action"]')?.click();
    await until(() => {
      expect(studio.submitted).toHaveLength(32);
    });
  });

  it('asks nothing at 64 frames', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    await typePrompt(wrapper, '{a|b|c|d} {e|f|g|h} {i|j}');
    await countField(wrapper).setValue('2');
    await nextTick();

    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(32);
    });
    expect(confirmDialog()).toBeNull();
  });

  it('holds no ceiling: a 1,500-frame matrix asks with the count and, after «Запустити», sends every request', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    const options = (size: number): string =>
      `{${Array.from({ length: size }, (_, i) => `v${String(i)}`).join('|')}}`;
    await typePrompt(wrapper, `${options(15)} ${options(10)} ${options(10)}`);
    await countField(wrapper).setValue('1');
    await nextTick();

    expect(button(wrapper).attributes('disabled')).toBeUndefined();
    pressGenerate();
    await until(() => {
      expect(confirmDialog()?.textContent).toContain(w().web.features.compose.matrixQuestion(1500));
    });
    expect(studio.submitted).toEqual([]);

    document.body.querySelector<HTMLElement>('[data-testid="confirm-action"]')?.click();
    await until(() => {
      expect(studio.submitted).toHaveLength(1500);
    });
  });
});
