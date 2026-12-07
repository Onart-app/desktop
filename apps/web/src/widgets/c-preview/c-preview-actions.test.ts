import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { framesWord } from '../../shared/lib/index.ts';
import { clearToasts, CToastHost } from '../../shared/ui/index.ts';
import { setHost } from '../../testing/host.ts';
import { modelInfoFixture } from '../../testing/fixtures.ts';
import { A, B, C, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { button, mounted, openPreview, press, text, toastTexts } from './test-dom.ts';

import { ModelInfoSchema } from '@onart/contracts';

import type { FrameId, Vote } from '@onart/contracts';

const open = (frameId: FrameId | null, options?: Parameters<typeof fakePreviewStudio>[0]) =>
  openPreview(fakePreviewStudio(options), frameId, PREVIEW_IDS);

const writeText = vi.fn(() => Promise.resolve());
let toastHost: ReturnType<typeof mount<typeof CToastHost>>;

beforeEach(() => {
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  toastHost = mount(CToastHost, { attachTo: document.body });
});
afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  toastHost.unmount();
  clearToasts();
  writeText.mockClear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the actions', () => {
  it('sends «у референси» and «промт у поле» to the parameters panel', async () => {
    const { wrapper, intents } = await open(A);
    await button(wrapper, 'У референси').trigger('click');
    expect(intents).toEqual([{ kind: 'ref', ids: [A] }]);
    expect(wrapper.emitted('close')).toBeUndefined();
    await button(wrapper, 'Промт у поле').trigger('click');
    expect(intents.at(-1)).toEqual({ kind: 'prompt', id: A });
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('sends «згенерувати ще раз» to the parameters panel and leaves for the new tile', async () => {
    const { wrapper, intents } = await open(A);
    await button(wrapper, 'Згенерувати ще раз').trigger('click');
    expect(intents).toEqual([{ kind: 'variants', ids: [A] }]);
    expect(wrapper.emitted('close')).toHaveLength(1);
  });
  it('likes and takes the like off, the button showing the state', async () => {
    const { wrapper, calls } = await open(A);
    await button(wrapper, 'Подобається').trigger('click');
    expect(calls.vote).toHaveBeenCalledWith({ ids: [A], vote: 'like' });
    await until(() => {
      expect(button(wrapper, w().web.widgets.cPreview.like).attributes('aria-pressed')).toBe(
        'true',
      );
    });
    await button(wrapper, 'Подобається').trigger('click');
    expect(calls.vote).toHaveBeenLastCalledWith({ ids: [A], vote: null });
  });

  it('dislikes without a toast where the gallery still shows the frame', async () => {
    const { wrapper, calls } = await open(A);
    await button(wrapper, 'Не подобається').trigger('click');
    await until(() => {
      expect(button(wrapper, w().web.widgets.cPreview.dislike).attributes('aria-pressed')).toBe(
        'true',
      );
    });
    expect(calls.vote).toHaveBeenLastCalledWith({ ids: [A], vote: 'dislike' });
    expect(toastTexts().join('|')).not.toContain(
      w().web.features.frameActions.hidden(framesWord(1)),
    );
  });

  it('dislikes with a toast when the gallery hides the frame, stays on it, and the undo gives back the vote it had', async () => {
    const { wrapper, calls } = await open(A);
    await wrapper.setProps({ hidesVote: (vote: Vote | null) => vote === 'dislike' });
    await button(wrapper, 'Подобається').trigger('click');
    await until(() => {
      expect(button(wrapper, w().web.widgets.cPreview.like).attributes('aria-pressed')).toBe(
        'true',
      );
    });
    await button(wrapper, 'Не подобається').trigger('click');
    await until(() => {
      expect(button(wrapper, w().web.widgets.cPreview.dislike).attributes('aria-pressed')).toBe(
        'true',
      );
    });
    expect(calls.vote).toHaveBeenLastCalledWith({ ids: [A], vote: 'dislike' });
    expect(wrapper.emitted('close')).toBeUndefined();
    expect(wrapper.emitted('open')).toBeUndefined();
    expect(toastTexts().join('|')).toContain(w().web.features.frameActions.hidden(framesWord(1)));
    [...document.body.querySelectorAll('button')]
      .find((item) => item.textContent.trim() === 'Скасувати')
      ?.click();
    await until(() => {
      expect(calls.vote).toHaveBeenLastCalledWith({ ids: [A], vote: 'like' });
    });
  });

  it('refines: img2img from the frame at the detail profile, as a version, and stays open for its work', async () => {
    const { wrapper, calls, frames } = await open(A);
    await until(() => {
      expect(
        wrapper.find(`button[aria-label="${w().web.features.frameActions.rows.detail}"]`).exists(),
      ).toBe(true);
    });
    await button(wrapper, 'Деталізувати').trigger('click');
    await until(() => {
      expect(calls.submit).toHaveBeenCalled();
    });
    expect(calls.submit.mock.calls[0]?.[0]).toEqual({
      projectId: frames.get(A)?.projectId,
      threadId: 'thr_0000000001',
      model: 'qwen-image-2.1',
      mode: 'img2img',
      prompt: 'a fox in snow',
      negative: 'blurry',
      profile: 'detail',
      init: A,
      asVersion: true,
      aspect: '2:3',
      seeds: [4242],
    });
    expect(wrapper.emitted('close')).toBeUndefined();
  });

  it('opens the frame the job cache already had instead of closing', async () => {
    const { wrapper } = await open(A, { cached: true });
    await until(() => {
      expect(
        wrapper.find(`button[aria-label="${w().web.features.frameActions.rows.detail}"]`).exists(),
      ).toBe(true);
    });
    await button(wrapper, 'Деталізувати').trigger('click');
    await until(() => {
      expect(wrapper.emitted('open')).toEqual([[C]]);
    });
    expect(wrapper.emitted('close')).toBeUndefined();
  });

  it('tells on D why a model without the detail profile cannot refine, as the gallery does', async () => {
    const { wrapper, calls } = await open(A, { profiles: ['sketch', 'standard'] });
    await until(() => {
      expect(text(wrapper, 'preview-row-model')).toContain('Qwen-Image 2.1');
    });
    press('KeyD');
    await until(() => {
      expect(toastTexts()).toContain(w().web.features.frameActions.cannotRefine);
    });
    expect(calls.submit).not.toHaveBeenCalled();
    expect(wrapper.emitted('close')).toBeUndefined();
  });

  it('upscales to 2048 and cuts out the background', async () => {
    const { wrapper, calls } = await open(A);
    await button(wrapper, 'Збільшити до 2048').trigger('click');
    await until(() => {
      expect(calls.run).toHaveBeenCalledWith({ frameId: A, kind: 'upscale-2048' });
    });
    await button(wrapper, 'Вирізати фон').trigger('click');
    await until(() => {
      expect(calls.run).toHaveBeenLastCalledWith({ frameId: A, kind: 'cutout' });
    });
  });

  it('upscales by a factor or to a typed long side from the second menu of «⋯» → «Збільшити…»', async () => {
    const { wrapper, calls } = await open(A);
    const sideField = `input[aria-label="${w().web.features.frameActions.longSide.label}"]`;
    const rowOf = (word: string): HTMLElement | undefined =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((row) =>
        row.textContent.includes(word),
      );
    await button(wrapper, 'Ще').trigger('click');
    await until(() => {
      expect(rowOf(w().web.features.frameActions.rows.upscaleTo)).toBeDefined();
    });
    rowOf('Збільшити…')?.click();
    await until(() => {
      expect(rowOf('×4')).toBeDefined();
    });
    rowOf('×4')?.click();
    await until(() => {
      expect(calls.run).toHaveBeenCalledWith({
        frameId: A,
        kind: 'upscale',
        upscale: { scale: 4 },
      });
    });
    // the typed side: Enter runs it
    await button(wrapper, 'Ще').trigger('click');
    await until(() => {
      expect(rowOf(w().web.features.frameActions.rows.upscaleTo)).toBeDefined();
    });
    rowOf('Збільшити…')?.click();
    await until(() => {
      expect(document.querySelector(sideField)).not.toBeNull();
    });
    const field = document.querySelector<HTMLInputElement>(sideField);
    if (field === null) {
      throw new Error('the typed side has no field');
    }
    field.focus();
    field.value = '3000';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await until(() => {
      expect(calls.run).toHaveBeenLastCalledWith({
        frameId: A,
        kind: 'upscale',
        upscale: { longSide: 3000 },
      });
    });
  });

  it('reveals the file in its folder from the «⋯» menu, which holds the sizes, the parameters copy, the save and the folder', async () => {
    const { wrapper, calls } = await open(A);
    await button(wrapper, 'Ще').trigger('click');
    await until(() => {
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
    });
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining(w().web.features.frameActions.rows.upscaleTo),
      expect.stringContaining(w().web.widgets.cPreview.copyParams),
      expect.stringContaining(w().web.features.frameActions.rows.save),
      expect.stringContaining(w().web.features.frameActions.rows.reveal),
    ]);
    rows[3]?.click();
    await until(() => {
      expect(calls.reveal).toHaveBeenCalledWith({ id: A });
    });
  });

  it('trashes the open frame from the bar’s «У кошик»', async () => {
    const { wrapper, calls } = await open(B);
    await button(wrapper, 'У кошик').trigger('click');
    await until(() => {
      expect(calls.trash).toHaveBeenCalledWith({ ids: [B] });
    });
  });

  it('runs the actions from the keyboard', async () => {
    const { wrapper, calls, intents } = await open(A);
    press('KeyR');
    press('Digit2');
    press('KeyB');
    press('KeyP');
    await until(() => {
      expect(calls.run).toHaveBeenCalledTimes(2);
      expect(calls.vote).toHaveBeenCalled();
    });
    expect(intents).toEqual([{ kind: 'ref', ids: [A] }]);
    // a queued job leaves the preview open (2048, cutout: the history row shows their work); «промт у поле» closes it
    const before = wrapper.emitted('close')?.length ?? 0;
    press('KeyT');
    expect(wrapper.emitted('close')).toHaveLength(before + 1);
    expect(intents.at(-1)).toEqual({ kind: 'prompt', id: A });
    // «промт із зображення» (I) hands the frame to the panel and closes the preview too
    press('KeyI');
    expect(wrapper.emitted('close')).toHaveLength(before + 2);
    expect(intents.at(-1)).toEqual({ kind: 'describe', id: A });
  });

  it('copies the prompt on Ctrl+Shift+C (Ctrl+C is the picture)', async () => {
    await open(A);
    press('KeyC', { ctrlKey: true, shiftKey: true });
    await until(() => {
      expect(writeText).toHaveBeenCalledWith('a fox in snow');
    });
    writeText.mockClear();
    // Ctrl+C is not the prompt any more, selected text or not
    press('KeyC', { ctrlKey: true });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('tells the user in a few words when an action fails', async () => {
    const { wrapper, calls } = await open(A);
    calls.run.mockRejectedValueOnce(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await button(wrapper, 'Вирізати фон').trigger('click');
    await until(() => {
      expect(toastTexts()).toContain(w().web.widgets.cPreview.done.cutoutFailed);
    });
  });
});

const menuRows = (): string[] =>
  [...document.querySelectorAll('.c-menu__label')].map((label) => label.textContent.trim());

const openMenu = async (wrapper: Awaited<ReturnType<typeof open>>['wrapper']) => {
  await wrapper
    .find('[data-testid="preview-image"]')
    .trigger('contextmenu', { clientX: 40, clientY: 50 });
  await until(() => {
    expect(menuRows().length).toBeGreaterThan(0);
  });
};

const pick = async (label: string) => {
  const row = [...document.querySelectorAll<HTMLElement>('[data-menu-row]')].find(
    (item) => item.textContent.includes(label) || item.getAttribute('aria-label') === label,
  );
  if (row === undefined) {
    throw new Error(`no menu row "${label}"`);
  }
  row.click();
  await until(() => {
    expect(document.querySelector('.c-menu')).toBeNull();
  });
};

describe('the right-click menu on the image', () => {
  it('runs a row on the open frame: the like and the trash', async () => {
    const { wrapper, calls } = await open(B);
    await openMenu(wrapper);
    await pick('Подобається');
    await until(() => {
      expect(calls.vote).toHaveBeenCalledWith({ ids: [B], vote: 'like' });
    });
    await openMenu(wrapper);
    await pick('У кошик');
    await until(() => {
      expect(calls.trash).toHaveBeenCalledWith({ ids: [B] });
    });
  });

  it('sends «Правити» to the parameters panel and closes', async () => {
    const { wrapper, intents } = await open(B);
    await openMenu(wrapper);
    await pick('Правити');
    expect(intents).toEqual([{ kind: 'edit', id: B }]);
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('keeps Esc for the menu: the preview stays open', async () => {
    const { wrapper } = await open(A);
    await openMenu(wrapper);
    press('Escape');
    expect(wrapper.emitted('close')).toBeUndefined();
  });
});

describe('«Показати в теці» away from the PC', () => {
  afterEach(() => {
    setHost('localhost');
  });

  it('is a refused «⋯» row and no key on another device', async () => {
    setHost('192.168.1.20');
    const { wrapper, calls } = await open(A);
    await button(wrapper, 'Ще').trigger('click');
    await until(() => {
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
    });
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining(w().web.features.frameActions.rows.upscaleTo),
      expect.stringContaining(w().web.widgets.cPreview.copyParams),
      expect.stringContaining(w().web.features.frameActions.rows.save),
      expect.stringContaining(w().web.features.frameActions.rows.reveal),
    ]);
    expect(rows[3]?.getAttribute('aria-disabled')).toBe('true');
    rows[3]?.click();
    expect(calls.reveal).not.toHaveBeenCalled();
    press('KeyR', { shiftKey: true, altKey: true });
    expect(calls.reveal).not.toHaveBeenCalled();
  });
});

describe('«У референси» of a model that edits from a base', () => {
  const editModel = ModelInfoSchema.parse({
    ...modelInfoFixture(),
    modes: [
      {
        name: 'edit',
        label: 'Edit',
        inputs: { refs: { min: 1, max: 2 }, init: false, mask: false, size: 'firstRef' },
      },
    ],
  });

  it('opens the two places instead of adding, and a pick acts as «Правити» and as «У референси» do', async () => {
    const studio = fakePreviewStudio();
    const models = { ...studio.client.models, list: () => Promise.resolve([editModel]) };
    const client = { ...studio.client, models };
    const { wrapper, intents, queryClient } = await openPreview(
      { ...studio, client },
      A,
      PREVIEW_IDS,
    );
    useDraftStore().modelId = editModel.id;
    await until(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    const places = async (label: string) => {
      await button(wrapper, 'У референси').trigger('click');
      await until(() => {
        expect(document.querySelectorAll('[data-menu-row]')).toHaveLength(2);
      });
      await pick(label);
    };
    await places('База');
    expect(intents).toEqual([{ kind: 'edit', id: A }]);
    expect(wrapper.emitted('close')).toHaveLength(1);
    await places('Референс');
    expect(intents.at(-1)).toEqual({ kind: 'ref', ids: [A] });
    expect(wrapper.emitted('close')).toHaveLength(1);
  });
});
