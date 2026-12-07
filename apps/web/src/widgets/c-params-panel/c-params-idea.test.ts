import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { cleanUp, ideaField, mountReady, promptField, typePrompt } from './test-harness.ts';

import type { VueWrapper } from '@vue/test-utils';

afterEach(cleanUp);

const generateButton = (wrapper: VueWrapper) => wrapper.get('[data-testid="generate"]');
const writeButton = (wrapper: VueWrapper) => wrapper.get('[data-testid="idea-write"]');
const typeIdea = (wrapper: VueWrapper, text: string) =>
  wrapper.get('.c-correction-row textarea').setValue(text);

describe('the «Задум» foot', () => {
  it('sends and writes nothing on a press while there is no text, and the «Задум» alone leaves the prompts to the assistant', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = await mountReady(studio);
    await generateButton(wrapper).trigger('click');
    await writeButton(wrapper).trigger('click');
    await flushPromises();
    expect(studio.submitted).toEqual([]);
    expect(studio.corrected).toEqual([]);
    expect(promptField(wrapper).value).toBe('');
  });

  it('writes the prompts from the «Задум» with the square and starts no frame', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = await mountReady(studio);
    await typeIdea(wrapper, 'a cat on the roof');
    await writeButton(wrapper).trigger('click');
    await until(() => {
      expect(promptField(wrapper).value).toBe('a cat on the roof (written)');
    });
    expect(ideaField(wrapper).value).toBe('');
    expect(studio.submitted).toEqual([]);
  });

  it('«Згенерувати» with empty prompts and a «Задум» waits for the assistant, then queues the frame at once', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = await mountReady(studio);
    await typeIdea(wrapper, 'a cat on the roof');
    await generateButton(wrapper).trigger('click');
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ prompt: 'a cat on the roof (written)' });
  });

  it('«Згенерувати» with both filled sends the prompt as it stands and leaves the assistant alone', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, 'a cat');
    await typeIdea(wrapper, 'на даху');
    await generateButton(wrapper).trigger('click');
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ prompt: 'a cat' });
    expect(studio.corrected).toEqual([]);
  });

  it('sends nothing when the assistant wrote nothing', async () => {
    const studio = fakeParamsStudio();
    studio.correction = () => Promise.reject(new Error('down'));
    const { wrapper } = await mountReady(studio);
    await typeIdea(wrapper, 'a cat on the roof');
    await generateButton(wrapper).trigger('click');
    await flushPromises();
    expect(studio.submitted).toEqual([]);
    expect(ideaField(wrapper).value).toBe('a cat on the roof');
  });
});
