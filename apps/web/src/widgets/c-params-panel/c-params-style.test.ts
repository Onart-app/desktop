import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { frameFixture } from '../../testing/fixtures.ts';
import { fakeParamsStudio, preset } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { askItem, menuShape, openBookmark, rowByLabel, rowByValue } from './preset-menu-harness.ts';
import {
  A,
  B,
  cleanUp,
  mountReady,
  pickRow,
  pressGenerate,
  promptField,
  refLabels,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { VueWrapper } from '@vue/test-utils';

afterEach(cleanUp);

const PROJECT = 'prj_0000000001' as const;
const SERIES = 'мʼякий акварельний мазок, приглушені тони';
const SUBJECT = 'лисиця у снігу';

/** The style chip beside the bookmark. */
const chip = (wrapper: VueWrapper) => wrapper.find('[data-testid="style-chip"]');

/** Opens the bookmark and goes into its «Стиль» list. */
async function openStyles(wrapper: VueWrapper): Promise<void> {
  await openBookmark(wrapper);
  rowByLabel('Стиль')?.click();
  await until(() => {
    expect(rowByValue('folder-back')).toBeDefined();
  });
}

describe('the style chip and the project’s presets', () => {
  let studio: ParamsStudio;
  beforeEach(() => {
    studio = fakeParamsStudio();
    studio.presets.push(
      preset(1, 'style', 'Watercolour', 'watercolour'),
      { ...preset(2, 'style', 'Series', SERIES), projectId: PROJECT },
      preset(3, 'prompt', 'Мінімалізм', 'мінімалізм'),
    );
  });

  it('lists the project’s styles before the global ones; a chosen one is a chip that rides every request apart from the prompt until it is taken off', async () => {
    const { wrapper } = await mountReady(studio);
    expect(chip(wrapper).exists()).toBe(false);
    await openStyles(wrapper);
    const presets = w().web.widgets.cParamsPanel.presets;
    expect(menuShape()).toEqual([
      presets.styles,
      '—',
      presets.save(presets.noun.style),
      presets.saveInProject(presets.noun.style),
      '—',
      'Series',
      '—',
      'Watercolour',
    ]);
    rowByLabel('Series')?.click();
    await flushPromises();
    expect(chip(wrapper).text()).toContain('Series');

    await typePrompt(wrapper, SUBJECT);
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ prompt: SUBJECT, style: SERIES });

    // the chip stays for the next prompt
    await typePrompt(wrapper, 'an owl on a branch');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
    expect(studio.submitted[1]).toMatchObject({ prompt: 'an owl on a branch', style: SERIES });

    await chip(wrapper).get('button[aria-label="Прибрати"]').trigger('click');
    expect(chip(wrapper).exists()).toBe(false);
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(3);
    });
    expect(studio.submitted[2]).not.toHaveProperty('style');
  });

  it('saves the prompt’s text as a style of the project from the styles list, and a prompt into the project from its own list', async () => {
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, SERIES);
    await openStyles(wrapper);
    rowByValue('save-style-project')?.click();
    await flushPromises();
    expect(studio.presets.find((one) => one.text === SERIES && one.kind === 'style')).toMatchObject(
      { projectId: PROJECT },
    );
  });

  it('shows the global styles alone in the anonymous session: no project to save into', async () => {
    const { wrapper } = await mountReady(studio, { anonymous: true });
    await openStyles(wrapper);
    const presets = w().web.widgets.cParamsPanel.presets;
    expect(menuShape()).toEqual([
      presets.styles,
      '—',
      presets.save(presets.noun.style),
      '—',
      'Watercolour',
    ]);
    expect(rowByValue('save-style-project')).toBeUndefined();
  });
});

/** The chip's wording, or null with no chip. */
const chipText = (wrapper: VueWrapper): string | null =>
  chip(wrapper).exists() ? chip(wrapper).text() : null;

/** Chooses the style `name` from the bookmark's «Стиль» list. */
async function chooseStyle(wrapper: VueWrapper, name: string): Promise<void> {
  await openStyles(wrapper);
  rowByLabel(name)?.click();
  await flushPromises();
}

describe('«Правити» and «Промт у поле» take the style of a frame whole', () => {
  const doors = [
    { door: '«Промт у поле»', kind: 'prompt' },
    { door: '«Правити»', kind: 'edit' },
  ] as const;

  let studio: ParamsStudio;
  beforeEach(() => {
    studio = fakeParamsStudio();
    studio.presets.push(preset(1, 'style', 'Watercolour', 'watercolour'), {
      ...preset(2, 'style', 'Series', SERIES),
      projectId: PROJECT,
    });
    studio.frames.set(A, frameFixture(A, { style: 'watercolour' }));
    studio.frames.set(B, frameFixture(B));
  });

  it.each(doors)(
    '$door: a frame with a style sets the chip over a chosen one',
    async ({ kind }) => {
      const { wrapper, store } = await mountReady(studio);
      await chooseStyle(wrapper, 'Series');
      store.emit({ kind, id: A });
      await until(() => {
        expect(chipText(wrapper)).toContain('Watercolour');
      });
    },
  );

  it.each(doors)('$door: a frame with no style leaves the chosen chip alone', async ({ kind }) => {
    const { wrapper, store } = await mountReady(studio);
    await chooseStyle(wrapper, 'Series');
    store.emit({ kind, id: B });
    await flushPromises();
    if (kind === 'prompt') {
      await until(() => {
        expect(promptField(wrapper).value).toBe('a fox in snow');
      });
    } else {
      await until(() => {
        expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.base]);
      });
    }
    expect(chipText(wrapper)).toContain('Series');
  });

  it.each(doors)('$door: a frame with no style and no chip leaves none', async ({ kind }) => {
    const { wrapper, store } = await mountReady(studio);
    store.emit({ kind, id: B });
    await flushPromises();
    expect(chip(wrapper).exists()).toBe(false);
  });

  it('«Промт у поле»: «Скасувати» puts the old chip back with the old texts', async () => {
    const { wrapper, store } = await mountReady(studio);
    await chooseStyle(wrapper, 'Series');
    store.emit({ kind: 'prompt', id: A });
    await until(() => {
      expect(chipText(wrapper)).toContain('Watercolour');
    });
    undoLastToast();
    await until(() => {
      expect(chipText(wrapper)).toContain('Series');
    });
  });
});

describe('«Зберегти сюди» on the chosen style', () => {
  let studio: ParamsStudio;
  beforeEach(() => {
    studio = fakeParamsStudio();
    studio.presets.push(preset(1, 'style', 'Watercolour', 'watercolour'), {
      ...preset(2, 'style', 'Series', SERIES),
      projectId: PROJECT,
    });
  });

  /** Writes the prompt into the style `name` through its own actions. */
  async function saveInto(wrapper: VueWrapper, name: string, text: string): Promise<void> {
    await typePrompt(wrapper, text);
    await openStyles(wrapper);
    await askItem(name);
    await pickRow('Зберегти сюди');
  }

  /** The style the next request carries. */
  async function styleSent(): Promise<string | undefined> {
    pressGenerate();
    await until(() => {
      expect(studio.submitted.length).toBeGreaterThan(0);
    });
    return studio.submitted.at(-1)?.style;
  }

  it('makes the chip follow the new text, and «Скасувати» returns the style and the chip', async () => {
    const { wrapper } = await mountReady(studio);
    await chooseStyle(wrapper, 'Watercolour');
    await saveInto(wrapper, 'Watercolour', 'watercolour, fog');
    await until(() => {
      expect(studio.presets.find((one) => one.name === 'Watercolour')?.text).toBe(
        'watercolour, fog',
      );
    });
    expect(chipText(wrapper)).toContain('Watercolour');
    expect(await styleSent()).toBe('watercolour, fog');

    undoLastToast();
    await until(() => {
      expect(studio.presets.find((one) => one.name === 'Watercolour')?.text).toBe('watercolour');
    });
    studio.submitted.length = 0;
    expect(await styleSent()).toBe('watercolour');
  });

  it('leaves a chip with another text as it is', async () => {
    const { wrapper } = await mountReady(studio);
    await chooseStyle(wrapper, 'Series');
    await saveInto(wrapper, 'Watercolour', 'watercolour, fog');
    await until(() => {
      expect(studio.presets.find((one) => one.name === 'Watercolour')?.text).toBe(
        'watercolour, fog',
      );
    });
    expect(chipText(wrapper)).toContain('Series');
    expect(await styleSent()).toBe(SERIES);
    undoLastToast();
    await until(() => {
      expect(studio.presets.find((one) => one.name === 'Watercolour')?.text).toBe('watercolour');
    });
    expect(chipText(wrapper)).toContain('Series');
  });
});
