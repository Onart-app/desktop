import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { useDraftStore } from '../../features/compose/index.ts';
import { useConnectionStore } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio, savedProfile } from '../../testing/params-studio.ts';
import { qwenInfo, stubInfo } from '../../testing/fake-models.ts';
import { deleteProfileInMenu } from './preset-menu-harness.ts';
import {
  cellOf,
  cleanUp,
  countField,
  mountPanel,
  mountReady,
  nameInput,
  pickRow,
  pressGenerate,
  ready,
  sliderOf,
  toastTexts,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

const mounted = (studio: ParamsStudio = fakeParamsStudio()) => mountReady(studio);

describe('the parameters panel, drawn from models.list', () => {
  it('starts on the model models.list marks as the default, not on the first one listed', async () => {
    const studio = fakeParamsStudio();
    studio.models = [stubInfo(), qwenInfo()];
    const { wrapper } = await mounted(studio);

    expect(cellOf(wrapper, w().web.entities.modelFiles.roles.diffusion).text()).toContain(
      'Qwen-Image 2.1',
    );
  });

  it('keeps the draft on its model while that model is not listed (its drive is away), says it is unavailable, and takes it back when it is listed again', async () => {
    const studio = fakeParamsStudio();
    const own = { ...qwenInfo(), id: 'on-the-sleeping-drive', name: 'Sleeper' };
    studio.models = [stubInfo(), own];
    const { wrapper, queryClient } = await mounted(studio);
    const draft = useDraftStore();
    await cellOf(wrapper, w().web.entities.modelFiles.roles.diffusion).trigger('click');
    await pickRow('Sleeper');
    expect(draft.modelId).toBe(own.id);

    studio.models = [stubInfo(), qwenInfo()];
    await queryClient.invalidateQueries();
    await until(() => {
      expect(cellOf(wrapper, w().web.entities.modelFiles.roles.diffusion).text()).toContain(
        w().common.modelAway,
      );
    });
    expect(draft.modelId).toBe(own.id);

    studio.models = [stubInfo(), own];
    await queryClient.invalidateQueries();
    await until(() => {
      expect(cellOf(wrapper, w().web.entities.modelFiles.roles.diffusion).text()).toContain(
        'Sleeper',
      );
    });
    expect(draft.modelId).toBe(own.id);
  });

  it('settles a clean panel that comes on screen with another workspace on the start model and profile, as the first one was', async () => {
    const { wrapper } = await mounted();
    const draft = useDraftStore();
    draft.show('wsp_000000000a', { kept: false, clean: null });
    draft.show('wsp_000000000b', { kept: false, clean: null });
    await ready(wrapper);

    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);
    expect(draft.modelId).not.toBeNull();
  });

  it('shows the error with a retry when models.list fails', async () => {
    const studio = fakeParamsStudio();
    let fail = true;
    const list = studio.client.models.list.bind(studio.client.models);
    (studio.client.models as unknown as { list: () => Promise<unknown> }).list = () =>
      fail ? Promise.reject(new Error('down')) : list();
    const { wrapper } = mountPanel(studio);
    await until(() => {
      expect(wrapper.find('[role="alert"]').exists()).toBe(true);
    });
    fail = false;
    await wrapper.get('.c-params-panel__retry').trigger('click');
    await ready(wrapper);
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);
  });
});

describe('a backend that does not answer', () => {
  it('keeps the fields, disables «Згенерувати» and says the one line on Ctrl+Enter instead of sending', async () => {
    const { wrapper, studio, queryClient } = await mounted();
    await typePrompt(wrapper, 'банер');
    // the event stream is trying to come back, and the next read of the models fails
    useConnectionStore().state = 'reconnecting';
    (studio.client.models as unknown as { list: () => Promise<unknown> }).list = () =>
      Promise.reject(new TypeError('Failed to fetch'));
    await queryClient.invalidateQueries();
    await nextTick();

    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);
    expect(wrapper.get('[data-testid="generate"]').attributes('disabled')).toBeDefined();
    pressGenerate();
    await until(() => {
      expect(toastTexts()).toContain(w().common.backendLost);
    });
    expect(studio.submitted).toEqual([]);
  });

  it('tells the event stream to look again when a send never arrived, so the button waits for the studio', async () => {
    const { wrapper, studio } = await mounted();
    await typePrompt(wrapper, 'банер');
    const connection = useConnectionStore();
    const before = connection.unanswered;
    studio.client.generate.submit = () => Promise.reject(new TypeError('Failed to fetch'));
    pressGenerate();
    await until(() => {
      expect(toastTexts()).toContain(w().common.backendLost);
    });
    expect(connection.unanswered).toBe(before + 1);
  });
});

describe('profiles', () => {
  it('switches with Alt+1…9 and with the wheel over the name', async () => {
    const { wrapper } = await mounted();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit1', altKey: true, bubbles: true }),
    );
    await nextTick();
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.sketch);
    expect(sliderOf(wrapper, w().web.entities.frame.params.steps).attributes('aria-valuenow')).toBe(
      '20',
    );

    // the wheel over a name that does not hold the focus scrolls the panel and switches nothing
    await nameInput(wrapper).trigger('wheel', { deltaY: 100 });
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.sketch);
    nameInput(wrapper).element.focus();
    await nameInput(wrapper).trigger('wheel', { deltaY: 100 });
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);
    await nameInput(wrapper).trigger('wheel', { deltaY: -100 });
    await nameInput(wrapper).trigger('wheel', { deltaY: -100 });
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.detail);
  });

  it('says «Свій» once a value changes, and saves a new profile from a typed name with ✓ or Enter', async () => {
    const { wrapper, studio } = await mounted();
    await sliderOf(wrapper, w().web.entities.frame.params.steps).trigger('keydown', {
      key: 'ArrowRight',
      code: 'ArrowRight',
    });
    expect(nameInput(wrapper).element.value).toBe('');
    expect(nameInput(wrapper).attributes('placeholder')).toBe(
      w().web.widgets.cParamsPanel.profile.custom,
    );

    await nameInput(wrapper).trigger('focus');
    await nameInput(wrapper).setValue('My sketch');
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.menu}"]`).exists(),
    ).toBe(false);
    await wrapper.get('[aria-label="Зберегти профіль"]').trigger('click');
    await until(() => {
      expect(studio.profiles.map((one) => one.name)).toEqual(['My sketch']);
    });
    expect(studio.profiles[0]?.values).not.toHaveProperty('aspect');
    expect(studio.profiles[0]?.values).not.toHaveProperty('count');
    expect(studio.profiles[0]?.values).toMatchObject({
      steps: 26,
      cfg: 1,
      cfgWithNegative: 2.5,
      longSide: 1024,
      sampler: 'euler',
      scheduler: 'simple',
      loras: [],
    });
    await until(() => {
      expect(toastTexts()).toContain(w().web.features.compose.profile.saved('My sketch'));
    });
    expect(nameInput(wrapper).element.value).toBe('My sketch');
    expect(wrapper.find(`[aria-label^="${w().common.delete}"]`).exists()).toBe(false);
  });

  it('says in the field that a name the model already has is taken: Enter saves nothing, no toast', async () => {
    const studio = fakeParamsStudio();
    studio.profiles.push(
      savedProfile(1, 'Banner', { steps: 30, cfg: 1, cfgWithNegative: 3, longSide: 2048 }),
    );
    const { wrapper } = await mounted(studio);
    await nameInput(wrapper).trigger('focus');
    await nameInput(wrapper).setValue('Banner');
    await nameInput(wrapper).trigger('keydown', { key: 'Enter', code: 'Enter' });
    await flushPromises();
    expect(nameInput(wrapper).attributes('aria-invalid')).toBe('true');
    expect(toastTexts()).toEqual([]);
    expect(studio.profiles).toHaveLength(1);
    expect(nameInput(wrapper).element.value).toBe('Banner');
  });

  it('drops a typed name on Esc', async () => {
    const { wrapper } = await mounted();
    await nameInput(wrapper).trigger('focus');
    await nameInput(wrapper).setValue('Щось');
    await nameInput(wrapper).trigger('keydown', { key: 'Escape', code: 'Escape' });
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);
  });

  it('deletes an own profile with an undo', async () => {
    const studio = fakeParamsStudio();
    studio.profiles.push(
      savedProfile(1, 'Banner', { steps: 30, cfg: 1, cfgWithNegative: 3, longSide: 2048 }),
    );
    const { wrapper } = await mounted(studio);
    await wrapper.get('[aria-label="Профілі"]').trigger('click');
    await pickRow('Banner');
    expect(nameInput(wrapper).element.value).toBe('Banner');

    await deleteProfileInMenu(wrapper, 'Banner');
    await until(() => {
      expect(studio.profiles).toHaveLength(0);
    });
    await until(() => {
      expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);
    });
    await until(() => {
      expect(toastTexts()).toContain(w().web.features.compose.profile.deleted('Banner'));
    });
    undoLastToast();
    await until(() => {
      expect(studio.profiles.map((one) => one.name)).toEqual(['Banner']);
    });
  });
});

describe('«Згенерувати»', () => {
  it('sends the plain panel to the project thread: Ctrl+Enter or the button', async () => {
    const { wrapper, studio } = await mounted();
    await typePrompt(wrapper, 'yellow ice cream');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toEqual({
      projectId: 'prj_0000000001',
      threadId: 'thr_0000000001',
      author: 'user',
      model: 'qwen-image-2.1',
      mode: 't2i',
      prompt: 'yellow ice cream',
      profile: 'standard',
      aspect: '1:1',
      seeds: { count: 2 },
    });

    await wrapper.get('[data-testid="generate"]').trigger('click');
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
  });

  it("sends the user's choices: format, count, profile, steps, cfg, sampler", async () => {
    const { wrapper, studio } = await mounted();
    await typePrompt(wrapper, 'банер');
    await wrapper.findAll('.c-segmented__item')[0]?.trigger('click');
    await countField(wrapper).setValue('8');
    await sliderOf(wrapper, w().web.entities.frame.params.steps).trigger('keydown', {
      key: 'ArrowRight',
      code: 'ArrowRight',
      shiftKey: true,
    });
    await sliderOf(wrapper, 'Сила промту').trigger('keydown', { key: 'End', code: 'End' });
    await cellOf(wrapper, 'Семплер').trigger('click');
    await pickRow('heun');

    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({
      aspect: '16:9',
      seeds: { count: 8 },
      profile: 'standard',
      advanced: { steps: 35, cfg: 6, sampler: 'heun' },
    });
  });

  it('says what is missing and focuses the prompt instead of sending an empty prompt', async () => {
    const { wrapper, studio } = await mounted();
    pressGenerate();
    await until(() => {
      expect(document.activeElement).toBe(wrapper.get('textarea').element);
    });
    expect(toastTexts()).toEqual([w().web.features.compose.helper.nothingWritten]);
    expect(studio.submitted).toHaveLength(0);
  });

  it('keeps the focus in the prompt after Ctrl+Enter sent the request', async () => {
    const { wrapper, studio } = await mounted();
    await typePrompt(wrapper, 'банер');
    const field = wrapper.get('[data-prompt-field] textarea').element as HTMLTextAreaElement;
    field.focus();
    // whatever the send re-draws may take the focus: the key's focus comes back
    const submit = studio.client.generate.submit;
    studio.client.generate.submit = (request) => {
      field.blur();
      return submit(request);
    };
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    await flushPromises();
    expect(document.activeElement).toBe(field);
  });

  it('says the plain line, never the studio English, when a send fails', async () => {
    const { wrapper, studio } = await mounted();
    studio.submitFails = new Error('Модель не встановлена');
    await typePrompt(wrapper, 'банер');
    pressGenerate();
    await until(() => {
      expect(toastTexts()).toContain(w().web.features.compose.generateFailed);
    });
  });

  it('has no target in «Усе вибране»: the button says to pick a project and Ctrl+Enter does nothing', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = mountPanel(studio, { projectId: null });
    await ready(wrapper);
    await typePrompt(wrapper, 'банер');
    expect(wrapper.get('[data-testid="generate"]').text()).toBe(
      w().web.widgets.cParamsPanel.chooseCollection,
    );
    expect(wrapper.get('[data-testid="generate"]').attributes('disabled')).toBeDefined();
    pressGenerate();
    await nextTick();
    expect(studio.submitted).toHaveLength(0);
  });

  it('sends from «Усе вибране» to the last project on screen, naming it in the button’s hint', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = mountPanel(studio, { projectId: null, target: { name: 'Місто' } });
    await ready(wrapper);
    await typePrompt(wrapper, 'банер');
    expect(wrapper.get('[data-testid="generate"]').text()).toContain(w().common.generate);
    expect(wrapper.get('[data-testid="generate"]').attributes('disabled')).toBeUndefined();
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ projectId: 'prj_0000000001' });
  });
});

describe('the negative prompt and cfg', () => {
  it("opening enables it and moves cfg to the profile's value with a negative; closing moves it back and keeps the text", async () => {
    const { wrapper, studio } = await mounted();
    const toggle = (): HTMLElement =>
      wrapper.findAll<HTMLElement>('.c-section-header')[0]?.element ?? document.body;
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(
      wrapper
        .find(`textarea[placeholder="${w().web.widgets.cParamsPanel.negativePlaceholder}"]`)
        .exists(),
    ).toBe(false);

    await wrapper.findAll('.c-section-header')[0]?.trigger('click');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    await wrapper
      .get(`textarea[placeholder="${w().web.widgets.cParamsPanel.negativePlaceholder}"]`)
      .setValue('blurry');
    // opening it moved cfg to 2.5, which is the profile's own value: the header still reads the profile
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);

    await typePrompt(wrapper, 'банер');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ negative: 'blurry' });
    expect(studio.submitted[0]).not.toHaveProperty('advanced');

    await wrapper.findAll('.c-section-header')[0]?.trigger('click');
    expect(
      wrapper
        .find(`textarea[placeholder="${w().web.widgets.cParamsPanel.negativePlaceholder}"]`)
        .exists(),
    ).toBe(false);
    await wrapper.findAll('.c-section-header')[0]?.trigger('click');
    expect(
      (
        wrapper.get(`textarea[placeholder="${w().web.widgets.cParamsPanel.negativePlaceholder}"]`)
          .element as HTMLTextAreaElement
      ).value,
    ).toBe('blurry');
    await wrapper.findAll('.c-section-header')[0]?.trigger('click');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
    expect(studio.submitted[1]).not.toHaveProperty('negative');
  });
});
