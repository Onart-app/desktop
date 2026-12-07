import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { withAreaMode } from '../../testing/fake-models.ts';
import { DETAIL_BOUNDS } from '../../testing/params-detail.ts';
import { fakeParamsStudio, holdFrames, studioError } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import {
  A,
  B,
  badgeOf,
  C,
  cleanUp,
  countField,
  dragCircleBy,
  menuRows,
  mountReady,
  pressGenerate,
  refLabels,
  toastTexts,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

import type { FrameIntent } from '../../entities/frame/index.ts';
import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { MaskRef } from '../../entities/frame/index.ts';
import type { VueWrapper } from '@vue/test-utils';

afterEach(cleanUp);

/** The area painted on frame A (1024 × 1536): an uploaded mask file. */
const MASK: MaskRef = { id: 'ast_0000000001', width: 1024, height: 1536 };

/** A studio whose first model has a mode that repaints an area: an init image, a mask and up to nine references. */
function areaStudio(withMode = true): ParamsStudio {
  const studio = holdFrames(fakeParamsStudio(), [A, B, C]);
  const [first] = studio.models;
  if (withMode && first !== undefined) {
    studio.models[0] = withAreaMode(first);
  }
  return studio;
}

const circles = (wrapper: VueWrapper) => wrapper.findAll('.c-refs-zone [data-testid="ref-circle"]');
const toggle = (wrapper: VueWrapper) => wrapper.get('[data-testid="edit-toggle"]');

/** The viewer confirmed an area on frame A: the panel takes the base and the mask. */
async function maskA(wrapper: VueWrapper, store: { emit: (intent: FrameIntent) => void }) {
  store.emit({ kind: 'masked', id: A, mask: MASK });
  await until(() => {
    expect(useDraftStore().mask).toEqual(MASK);
  });
  await flushPromises();
  return wrapper;
}

describe('«Правити ділянку» in the panel', () => {
  it('takes the frame as the base with its area, says so, and sends the area mode with the base as init', async () => {
    const { wrapper, store, studio } = await mountReady(areaStudio());
    await maskA(wrapper, store);
    const draft = useDraftStore();
    expect([draft.base, draft.refs.map((one) => one.id)]).toEqual([true, [A]]);
    expect(toastTexts().at(-1)).toBe(w().common.areaSet);
    // the base, and its area as a circle of its own
    expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.base, w().common.area]);

    await typePrompt(wrapper, 'червона шапка');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    const [sent] = studio.submitted;
    expect(sent).toMatchObject({ mode: 'repaint', init: A, mask: MASK.id, asVersion: true });
    expect(sent).not.toHaveProperty('refs');
    expect(sent).not.toHaveProperty('aspect');
    expect(sent).not.toHaveProperty('size');
  });

  it('sends the other references after the base as the mode takes them', async () => {
    const { wrapper, store, studio } = await mountReady(areaStudio());
    await maskA(wrapper, store);
    store.emit({ kind: 'ref', ids: [B] });
    await until(() => {
      expect(useDraftStore().refs).toHaveLength(2);
    });
    await typePrompt(wrapper, 'шапка як на другому');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ init: A, mask: MASK.id, refs: [B] });
  });

  it('takes the area on a model that takes no references but has a mode for it', async () => {
    const studio = areaStudio(false);
    const [first] = studio.models;
    if (first !== undefined) {
      studio.models[0] = {
        ...first,
        modes: [
          { name: 'plain', label: 'Plain', inputs: { refs: null, init: false, mask: false } },
          { name: 'repaint', label: 'Repaint', inputs: { refs: null, init: true, mask: true } },
        ],
      };
    }
    const { wrapper, store } = await mountReady(studio);
    await maskA(wrapper, store);
    await typePrompt(wrapper, 'шапка');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ mode: 'repaint', init: A, mask: MASK.id });
  });

  it('keeps the area but sends a plain edit to a model with no mode for it', async () => {
    const { wrapper, store, studio } = await mountReady(areaStudio(false));
    await maskA(wrapper, store);
    await typePrompt(wrapper, 'шапка');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ mode: 'edit', refs: [A] });
    expect(studio.submitted[0]).not.toHaveProperty('mask');
    expect(studio.submitted[0]).not.toHaveProperty('init');
  });
});

/** The viewer confirmed detail areas beside an edit area on frame A. */
const DETAIL_EDIT_MASK: MaskRef = { ...MASK, detail: { areas: 2, strength: 0.4 } };
/** The viewer confirmed detail areas alone on frame A: the mask holds no edit area. */
const DETAIL_MASK: MaskRef = { ...DETAIL_EDIT_MASK, editless: true };

/** The count's group: it says whether the stepper is disabled. */
const countGroup = (wrapper: VueWrapper) => countField(wrapper).element.closest('[role="group"]');

describe('a detail-only mask in the panel', () => {
  it('has the assistant write each area’s prompt from its crop (with the «Задум» as the brief), then sends them by the areas’ own bounds, and the button says one frame', async () => {
    const { wrapper, store, studio } = await mountReady(areaStudio());
    store.emit({ kind: 'masked', id: A, mask: DETAIL_MASK });
    await until(() => {
      expect(useDraftStore().mask).toEqual(DETAIL_MASK);
    });
    useDraftStore().assign({ count: 3 });
    useDraftStore().idea = 'something to write';
    await flushPromises();
    expect(wrapper.get('[data-testid="generate"]').text()).toContain('×1');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.detailed).toMatchObject([
      { frameId: A, mask: MASK.id, instruction: 'something to write' },
    ]);
    expect(studio.submitted[0]).toMatchObject({
      init: A,
      mask: MASK.id,
      asVersion: true,
      detail: { areas: [{ bounds: DETAIL_BOUNDS, prompt: `area of ${A}` }] },
    });
    // the assistant's call is the only one: the prompt fields are not written
    expect(studio.corrected).toEqual([]);
    // the helper's marks are cleared once the pass is sent
    expect(useDraftStore().helperBusy).toBe(false);
  });

  it.each(['LLM_UNAVAILABLE', 'LLM_NO_VISION'])(
    'sends the pass without prompts and says why when the assistant answers %s',
    async (code) => {
      const studio = areaStudio();
      studio.detailing = () => Promise.reject(studioError(code, 'assistant'));
      const { store } = await mountReady(studio);
      store.emit({ kind: 'masked', id: A, mask: DETAIL_MASK });
      await until(() => {
        expect(useDraftStore().mask).toEqual(DETAIL_MASK);
      });
      const toastsBefore = toastTexts().length;
      pressGenerate();
      await until(() => {
        expect(studio.submitted).toHaveLength(1);
      });
      expect(studio.submitted[0]).toMatchObject({ init: A, detail: {} });
      expect(studio.submitted[0]?.detail).not.toHaveProperty('areas');
      expect(studio.detailed[0]).not.toHaveProperty('instruction');
      expect(toastTexts()).toHaveLength(toastsBefore + 1);
    },
  );

  it('sends nothing when the user takes the assistant’s call off the queue', async () => {
    const studio = areaStudio();
    studio.detailing = () => Promise.reject(studioError('CANCELLED', 'cancelled'));
    const { store } = await mountReady(studio);
    store.emit({ kind: 'masked', id: A, mask: DETAIL_MASK });
    await until(() => {
      expect(useDraftStore().mask).toEqual(DETAIL_MASK);
    });
    pressGenerate();
    await until(() => {
      expect(studio.detailed).toHaveLength(1);
      expect(useDraftStore().helperBusy).toBe(false);
    });
    await flushPromises();
    expect(studio.submitted).toEqual([]);
  });

  it('holds the count disabled at one in every edit, keeps the draft’s own, and gives it back when the edit ends', async () => {
    const { wrapper, store } = await mountReady(areaStudio());
    useDraftStore().assign({ count: 3 });
    store.emit({ kind: 'masked', id: A, mask: DETAIL_MASK });
    await until(() => {
      expect(useDraftStore().mask).toEqual(DETAIL_MASK);
    });
    await flushPromises();
    const heldAtOne = () => {
      expect(countField(wrapper).element.value).toBe('1');
      expect(countGroup(wrapper)?.getAttribute('aria-disabled')).toBe('true');
    };
    heldAtOne();
    // an edit area beside the detail ones, then the base alone with no area: still one edit
    useDraftStore().assign({ mask: DETAIL_EDIT_MASK });
    await flushPromises();
    heldAtOne();
    expect(wrapper.get('[data-testid="generate"]').text()).toContain('×1');
    useDraftStore().assign({ mask: null });
    await flushPromises();
    heldAtOne();
    // the edit ends: the draft's own count comes back and works
    useDraftStore().assign({ base: false });
    await flushPromises();
    expect(countField(wrapper).element.value).toBe('3');
    expect(countGroup(wrapper)?.getAttribute('aria-disabled')).toBeNull();
    expect(useDraftStore().count).toBe(3);
  });
});

describe('the edit toggle with an area', () => {
  it('a press switches edit off and the area goes with the base, under one «Прибрано: Ділянка» and «Скасувати»', async () => {
    const { wrapper, store } = await mountReady(areaStudio());
    await maskA(wrapper, store);
    const draft = useDraftStore();
    await toggle(wrapper).trigger('click');
    expect([draft.base, draft.mask]).toEqual([false, null]);
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.removed(w().common.area));
    undoLastToast();
    await flushPromises();
    expect([draft.base, draft.mask]).toEqual([true, MASK]);
  });

  it('«Скасувати» puts no area on a picture that became first meanwhile', async () => {
    const { wrapper, store } = await mountReady(areaStudio());
    await maskA(wrapper, store);
    const draft = useDraftStore();
    await toggle(wrapper).trigger('click');
    draft.removeRefs([A]);
    draft.addRefs([{ kind: 'frame', id: B, name: 'Кадр', thumb: '' }]);
    undoLastToast();
    await flushPromises();
    expect([draft.refs[0]?.id, draft.base, draft.mask]).toEqual([B, false, null]);
  });

  it('its right click asks the viewer to open the base in the area mode, with the draft area', async () => {
    const { wrapper, store } = await mountReady(areaStudio());
    await maskA(wrapper, store);
    const asked: FrameIntent[] = [];
    store.onIntent((intent) => {
      asked.push(intent);
    });
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5 });
    toggle(wrapper).element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(asked).toEqual([{ kind: 'inpaint', id: A, mask: MASK }]);
  });
});

describe('moving the circles with an area', () => {
  /** The base A with its area, and the references B and C: drawn A, area, B, C. */
  async function withRefs() {
    const ready = await mountReady(areaStudio());
    await maskA(ready.wrapper, ready.store);
    ready.store.emit({ kind: 'ref', ids: [B, C] });
    await until(() => {
      expect(circles(ready.wrapper)).toHaveLength(4);
    });
    return ready;
  }
  const LEFTS = [0, 40, 112, 152];

  it('takes the area with it when a reference is dragged to the base, and «Скасувати» brings back the order, the base and the area', async () => {
    const { wrapper } = await withRefs();
    const draft = useDraftStore();
    // B: its centre crosses the references’ left edge
    await dragCircleBy(wrapper, 2, -120, LEFTS);
    expect([draft.refs.map((one) => one.id), draft.base, draft.mask]).toEqual([
      [B, A, C],
      true,
      null,
    ]);
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.removed(w().common.area));
    undoLastToast();
    await flushPromises();
    expect([draft.refs.map((one) => one.id), draft.base, draft.mask]).toEqual([
      [A, B, C],
      true,
      MASK,
    ]);
  });

  it('keeps the base and its area when a reference only changes its place among the references', async () => {
    const { wrapper } = await withRefs();
    const draft = useDraftStore();
    const toasts = toastTexts().length;
    await dragCircleBy(wrapper, 3, -40, LEFTS);
    expect(draft.refs.map((one) => one.id)).toEqual([A, C, B]);
    expect(draft.mask).toEqual(MASK);
    expect(toastTexts()).toHaveLength(toasts);
  });

  it('takes the base back among the references with edit mode off and its area, and «Скасувати» restores base, place, mode and area', async () => {
    const { wrapper } = await withRefs();
    const draft = useDraftStore();
    // A: its centre ends over C’s place
    await dragCircleBy(wrapper, 0, 150, LEFTS);
    expect([draft.refs.map((one) => one.id), draft.base, draft.mask]).toEqual([
      [B, A, C],
      false,
      null,
    ]);
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.removed(w().common.area));
    undoLastToast();
    await flushPromises();
    expect([draft.refs.map((one) => one.id), draft.base, draft.mask]).toEqual([
      [A, B, C],
      true,
      MASK,
    ]);
  });
});

describe('the area’s circle', () => {
  it('is removed by its badge or Delete, under «Прибрано: Ділянка» and «Скасувати», and the base stays', async () => {
    const { wrapper, store } = await mountReady(areaStudio());
    await maskA(wrapper, store);
    const draft = useDraftStore();
    await badgeOf(wrapper, 1)?.trigger('click');
    expect([draft.base, draft.refs.length, draft.mask]).toEqual([true, 1, null]);
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.removed(w().common.area));
    expect(circles(wrapper)).toHaveLength(1);
    undoLastToast();
    await flushPromises();
    expect(draft.mask).toEqual(MASK);

    await wrapper
      .findAll('.c-refs-zone .c-ref-circles__circle')[1]
      ?.trigger('keydown', { key: 'Delete', code: 'Delete' });
    expect(draft.mask).toBeNull();
  });

  it('opens the base in the area mode on a press, and has «Правити ділянку» and «Прибрати ділянку» in its menu', async () => {
    const { wrapper, store } = await mountReady(areaStudio());
    await maskA(wrapper, store);
    const asked: FrameIntent[] = [];
    store.onIntent((intent) => {
      asked.push(intent);
    });
    await wrapper.findAll('.c-refs-zone .c-ref-circles__circle')[1]?.trigger('click');
    expect(asked).toEqual([{ kind: 'inpaint', id: A, mask: MASK }]);

    await circles(wrapper)[1]?.trigger('contextmenu', { clientX: 10, clientY: 10 });
    await until(() => {
      expect(menuRows()).toHaveLength(2);
    });
    expect(menuRows().map((one) => one.querySelector('.c-menu__label')?.textContent)).toEqual([
      w().common.editArea,
      w().common.removeArea,
    ]);
    menuRows()[0]?.click();
    await flushPromises();
    expect(asked).toHaveLength(2);
  });
});

describe('the base’s circle with an area', () => {
  it('has «Прибрати ділянку» on top of the frame menu, which drops only the area, with «Скасувати»', async () => {
    const { wrapper, store } = await mountReady(areaStudio());
    await maskA(wrapper, store);
    await circles(wrapper)[0]?.trigger('contextmenu', { clientX: 10, clientY: 10 });
    await until(() => {
      expect(menuRows().length).toBeGreaterThan(3);
    });
    const labels = menuRows().map((one) => one.querySelector('.c-menu__label')?.textContent);
    expect(labels[0]).toBe(w().common.removeArea);
    expect(labels).toContain(w().web.features.frameActions.rows.params);
    expect(labels).not.toContain(w().web.features.frameActions.rows.ref);
    menuRows()[0]?.click();
    await flushPromises();
    const draft = useDraftStore();
    expect([draft.base, draft.refs.length, draft.mask]).toEqual([true, 1, null]);
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.removed(w().common.area));
    undoLastToast();
    await flushPromises();
    expect(draft.mask).toEqual(MASK);
  });

  it('takes the area with it when the base is removed, and «Скасувати» brings both back', async () => {
    const { wrapper, store } = await mountReady(areaStudio());
    await maskA(wrapper, store);
    const draft = useDraftStore();
    await badgeOf(wrapper, 0)?.trigger('click');
    await until(() => {
      expect(draft.refs).toHaveLength(0);
    });
    expect(draft.mask).toBeNull();
    undoLastToast();
    await until(() => {
      expect(draft.refs).toHaveLength(1);
    });
    expect([draft.base, draft.mask]).toEqual([true, MASK]);
  });

  it('is replaced with its area when another frame becomes the base', async () => {
    const { wrapper, store } = await mountReady(areaStudio());
    await maskA(wrapper, store);
    store.emit({ kind: 'edit', id: B });
    await until(() => {
      expect(useDraftStore().refs[0]?.id).toBe(B);
    });
    expect(useDraftStore().mask).toBeNull();
  });
});
