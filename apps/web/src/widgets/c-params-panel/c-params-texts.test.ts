import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { carryIds } from '../../testing/carry.ts';
import { frameFixture } from '../../testing/fixtures.ts';
import { fakeParamsStudio, holdFrames, preset } from '../../testing/params-studio.ts';
import { menuShape, openBookmark, rowByLabel, savedLabels } from './preset-menu-harness.ts';
import {
  A,
  B,
  badgeOf,
  C,
  cleanUp,
  D,
  dragCircleBy,
  mountReady,
  nameInput,
  negativeField,
  pressGenerate,
  promptField,
  refLabels,
  toastTexts,
  toggleNegative,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

import type { FrameId } from '@onart/contracts';
import type { ParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

const mounted = (studio: ParamsStudio = fakeParamsStudio()) => mountReady(studio);

/** The captions of the reference circles the panel draws. */
const image = (n: number): string => w().web.features.compose.chip.image(n);
const base = (): string => w().web.features.compose.chip.base;

/** The panel over a studio that knows the frames the references name (it reads each one's record). */
const heldMounted = () => mountReady(holdFrames(fakeParamsStudio(), [A, B, C, D]));

describe('saved prompts', () => {
  let studio: ParamsStudio;
  beforeEach(() => {
    studio = fakeParamsStudio();
    studio.presets.push(
      preset(1, 'prompt', 'Minimal', 'minimal, clean lines'),
      preset(2, 'prompt', 'Golden hour', 'golden hour'),
    );
  });

  it("inserts a saved prompt's text at the caret with a comma, from the bookmark's menu", async () => {
    const { wrapper } = await mounted(studio);
    await typePrompt(wrapper, 'cat on the roof');
    promptField(wrapper).setSelectionRange(3, 3);
    await openBookmark(wrapper);
    await until(() => {
      expect(savedLabels()).toHaveLength(2);
    });
    rowByLabel('Golden hour')?.click();
    await flushPromises();
    expect(promptField(wrapper).value).toBe('cat, golden hour, on the roof');
    // a press on a row closes the menu
    expect(menuShape()).toEqual([]);
  });

  it('saves with Ctrl+S: the prompt, or the negative when the focus is in it', async () => {
    const { wrapper } = await mounted(studio);
    await typePrompt(wrapper, 'новий промт');
    await wrapper
      .get('textarea[placeholder="Опис кадру"]')
      .trigger('keydown', { code: 'KeyS', ctrlKey: true });
    await until(() => {
      expect(studio.presets.filter((one) => one.kind === 'prompt')).toHaveLength(3);
    });
    // at once: the menu stays shut
    expect(menuShape()).toEqual([]);

    await toggleNegative(wrapper);
    await wrapper
      .get(`textarea[placeholder="${w().web.widgets.cParamsPanel.negativePlaceholder}"]`)
      .setValue('blurry and noise');
    await wrapper
      .get(`textarea[placeholder="${w().web.widgets.cParamsPanel.negativePlaceholder}"]`)
      .trigger('keydown', { code: 'KeyS', ctrlKey: true });
    await until(() => {
      expect(
        studio.presets.filter((one) => one.kind === 'negative').map((one) => one.text),
      ).toEqual(['blurry and noise']);
    });
  });

  it('opens the negative when a saved negative is pressed, and inserts its text there', async () => {
    studio.presets.push(preset(3, 'negative', 'General', 'blurry, noise'));
    const { wrapper } = await mounted(studio);
    await toggleNegative(wrapper);
    await openBookmark(wrapper, 'negative');
    rowByLabel('General')?.click();
    await flushPromises();
    expect(negativeField(wrapper).value).toBe('blurry, noise');
    await openBookmark(wrapper, 'negative');
    rowByLabel('General')?.click();
    await flushPromises();
    expect(negativeField(wrapper).value).toBe('blurry, noise, blurry, noise');
  });
});

describe('references', () => {
  it("takes frames from the gallery's intent, says so with an undo, and does not add one twice", async () => {
    const { wrapper, store } = await heldMounted();
    store.emit({ kind: 'ref', ids: [A, B] });
    await nextTick();
    expect(refLabels(wrapper)).toEqual([image(1), image(2)]);
    expect(
      wrapper.findAll('.c-refs-zone .c-ref-circles__picture').map((img) => img.attributes('src')),
    ).toEqual([`/files/${A}?w=256`, `/files/${B}?w=256`]);
    expect(toastTexts()).toEqual([w().web.features.compose.refs.added(2)]);

    store.emit({ kind: 'ref', ids: [B] });
    await nextTick();
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.refs.alreadyIn(image(2)));
    expect(refLabels(wrapper)).toHaveLength(2);

    store.emit({ kind: 'ref', ids: [C] });
    await nextTick();
    expect(toastTexts().at(-1)).toBe(w().common.addedToRefs);
    undoLastToast();
    await nextTick();
    expect(refLabels(wrapper)).toEqual([image(1), image(2)]);
  });

  it('removes a circle with its badge, with an undo that puts it back at its place', async () => {
    const { wrapper, store } = await heldMounted();
    store.emit({ kind: 'ref', ids: [A, B, C] });
    await nextTick();
    await badgeOf(wrapper, 1)?.trigger('click');
    expect(refLabels(wrapper)).toEqual([image(1), image(2)]);
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.removed(image(2)));
    undoLastToast();
    await nextTick();
    expect(refLabels(wrapper)).toEqual([image(1), image(2), image(3)]);
    expect(
      wrapper.findAll('.c-refs-zone .c-ref-circles__picture').map((img) => img.attributes('src')),
    ).toEqual([`/files/${A}?w=256`, `/files/${B}?w=256`, `/files/${C}?w=256`]);
  });

  it('opens the pressed circle’s frame in the viewer, and only its badge removes', async () => {
    const { wrapper, store } = await heldMounted();
    const opened: unknown[] = [];
    store.onIntent((intent) => {
      if (intent.kind === 'open') {
        opened.push(intent.id);
      }
    });
    store.emit({ kind: 'ref', ids: [A, B] });
    await nextTick();
    const circles = wrapper.findAll('.c-refs-zone .c-ref-circles__circle');
    // the circle's own name says what a press does; the remove words belong to the badge
    expect(circles[1]?.attributes('aria-label')).toBe(
      `${image(2)}: ${w().web.features.frameActions.rows.open}`,
    );
    expect(badgeOf(wrapper, 1)?.attributes('aria-label')).toBe(
      w().web.shared.ui.refCircleRemove(image(2)),
    );

    await circles[1]?.trigger('click');
    expect(opened).toEqual([B]);
    expect(refLabels(wrapper)).toEqual([image(1), image(2)]);

    await badgeOf(wrapper, 1)?.trigger('click');
    expect(refLabels(wrapper)).toEqual([image(1)]);
    expect(opened).toEqual([B]);
  });

  it('turns the generation into an edit with the «Редагування» toggle, the first reference the base', async () => {
    const { wrapper, store, studio } = await heldMounted();
    const toggle = () => wrapper.find<HTMLButtonElement>('[data-testid="edit-toggle"]');
    // nothing to be the base of: the toggle is not there
    expect(toggle().exists()).toBe(false);
    store.emit({ kind: 'ref', ids: [A, B] });
    await nextTick();
    expect(toggle().attributes('aria-pressed')).toBe('false');
    expect(wrapper.get('.c-prompt-fields__label').text()).toBe(w().web.widgets.cParamsPanel.prompt);

    await toggle().trigger('click');
    expect(toggle().attributes('aria-pressed')).toBe('true');
    expect(refLabels(wrapper)).toEqual([base(), image(2)]);
    expect(wrapper.get('.c-prompt-fields__label').text()).toBe(
      w().web.widgets.cParamsPanel.whatToChange,
    );

    await typePrompt(wrapper, 'make the ice cream yellow');
    useDraftStore().assign({ count: 3 });
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    // an edit is made once, whatever the draft's count
    expect(studio.submitted[0]).toMatchObject({
      mode: 'edit',
      refs: [A, B],
      prompt: 'make the ice cream yellow',
      seeds: { count: 1 },
    });

    await toggle().trigger('click');
    expect(refLabels(wrapper)).toEqual([image(1), image(2)]);
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
    expect(studio.submitted[1]).toMatchObject({ mode: 'ref', refs: [A, B], seeds: { count: 3 } });

    // the last reference going takes edit mode and its toggle with it; a press never picks a base
    await toggle().trigger('click');
    await badgeOf(wrapper, 1)?.trigger('click');
    expect(refLabels(wrapper)).toEqual([base()]);
    await badgeOf(wrapper, 0)?.trigger('click');
    expect(toggle().exists()).toBe(false);
    undoLastToast();
    await nextTick();
    expect(toggle().attributes('aria-pressed')).toBe('true');
  });

  it('moves a reference along its stack by a drag, leaving the base and saying nothing', async () => {
    const { wrapper, store } = await heldMounted();
    store.emit({ kind: 'ref', ids: [A, B, C] });
    await nextTick();
    await wrapper.get('[data-testid="edit-toggle"]').trigger('click');
    const toastsBefore = toastTexts().length;
    // the base A, then the references B and C after a gap; C is dragged onto B's place
    await dragCircleBy(wrapper, 2, -40, [0, 112, 152]);
    expect(
      wrapper.findAll('.c-refs-zone .c-ref-circles__picture').map((img) => img.attributes('src')),
    ).toEqual([`/files/${A}?w=256`, `/files/${C}?w=256`, `/files/${B}?w=256`]);
    expect(refLabels(wrapper)).toEqual([base(), image(2), image(3)]);
    expect(toastTexts()).toHaveLength(toastsBefore);
  });

  it('makes the reference dragged over the base stack the base, the old base the first reference, under one «Скасувати»', async () => {
    const { wrapper, store } = await heldMounted();
    store.emit({ kind: 'ref', ids: [A, B, C] });
    await nextTick();
    await wrapper.get('[data-testid="edit-toggle"]').trigger('click');
    await dragCircleBy(wrapper, 2, -120, [0, 112, 152]);
    expect(useDraftStore().refs.map((one) => one.id)).toEqual([C, A, B]);
    expect(useDraftStore().base).toBe(true);
    expect(toastTexts().at(-1)).toBe(w().web.features.compose.frameTo(base()));
    undoLastToast();
    await flushPromises();
    expect(useDraftStore().refs.map((one) => one.id)).toEqual([A, B, C]);
  });

  it('turns edit mode on when a reference is dragged to the base, and the base dragged among the references turns it off', async () => {
    const { wrapper, store } = await heldMounted();
    store.emit({ kind: 'ref', ids: [A, B] });
    await nextTick();
    const draft = useDraftStore();
    expect(draft.base).toBe(false);
    // no base stack is drawn: the references stand from the row's left edge, and half a circle further is the base
    await dragCircleBy(wrapper, 1, -100, [0, 40]);
    expect([draft.base, draft.refs.map((one) => one.id)]).toEqual([true, [B, A]]);
    // B is the base now: dragged right among the references it lands after A, edit mode off
    await dragCircleBy(wrapper, 0, 150, [0, 112]);
    expect([draft.base, draft.refs.map((one) => one.id)]).toEqual([false, [A, B]]);
  });

  it('starts an edit from the «edit» intent: the frame is the base and the prompt takes focus', async () => {
    const { wrapper, store } = await heldMounted();
    store.emit({ kind: 'edit', id: A });
    await until(() => {
      expect(refLabels(wrapper)).toEqual([base()]);
    });
    await until(() => {
      expect(document.activeElement).toBe(promptField(wrapper));
    });
    store.emit({ kind: 'edit', id: B });
    await nextTick();
    expect(refLabels(wrapper)).toEqual([base()]);
    expect(wrapper.get('.c-refs-zone .c-ref-circles__picture').attributes('src')).toBe(
      `/files/${B}?w=256`,
    );
  });

  it('shows the picture of a base taken from a frame of another collection and workspace', async () => {
    const studio = holdFrames(fakeParamsStudio(), [A]);
    const other = 'frm_00000000ff' as FrameId;
    studio.frames.set(other, frameFixture(other, { projectId: 'prj_00000000ff' }));
    const { wrapper, store } = await mountReady(studio);
    store.emit({ kind: 'edit', id: other });
    await until(() => {
      expect(refLabels(wrapper)).toEqual([base()]);
    });
    expect(wrapper.get('.c-refs-zone .c-ref-circles__picture').attributes('src')).toBe(
      `/files/${other}?w=256`,
    );
  });

  it('takes frames dropped on the zone, which shows its target while a frame is carried', async () => {
    const { wrapper } = await heldMounted();
    const carry = carryIds([A, B]);
    await nextTick();
    const targets = wrapper.findAll('.c-drop-zone__target');
    expect(targets.map((target) => target.get('.c-drop-zone__label').text())).toEqual([
      w().web.features.frameActions.rows.params,
      w().web.widgets.cParamsPanel.refs.addZone,
      w().web.widgets.cParamsPanel.pastePrompt,
      w().web.features.frameActions.rows.variants,
    ]);
    expect(targets[1]?.get('.c-drop-zone__sub').text()).toBe(image(1));

    carry.over(targets[1]?.element ?? null);
    await nextTick();
    expect(document.documentElement.dataset.drag).toBe('over');
    carry.release();
    await nextTick();
    expect(refLabels(wrapper)).toEqual([image(1), image(2)]);
    expect(wrapper.find('.c-drop-zone__target').exists()).toBe(false);
  });
});

describe("a frame's prompt", () => {
  it('goes into the fields from the «prompt» intent, opening the negative, with an undo', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A, { prompt: 'a fox in snow', negative: 'blurry' }));
    const { wrapper, store } = await mounted(studio);
    await typePrompt(wrapper, 'old prompt');

    store.emit({ kind: 'prompt', id: A });
    await until(() => {
      expect(promptField(wrapper).value).toBe('a fox in snow');
    });
    expect(negativeField(wrapper).value).toBe('blurry');
    expect(toastTexts()).toContain(w().web.features.compose.promptTaken);
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);

    undoLastToast();
    await flushPromises();
    expect(promptField(wrapper).value).toBe('old prompt');
    expect(
      wrapper
        .find(`textarea[placeholder="${w().web.widgets.cParamsPanel.negativePlaceholder}"]`)
        .exists(),
    ).toBe(false);
  });

  it('goes into the prompt when a frame is dropped on it', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(B, frameFixture(B, { prompt: 'a cat', negative: '' }));
    const { wrapper } = await mounted(studio);
    const carry = carryIds([B]);
    await nextTick();
    const prompt = wrapper
      .findAll('.c-drop-zone__target')
      .find((target) => target.text() === 'Вставити промт кадру');
    carry.over(prompt?.element ?? null);
    carry.release();
    await until(() => {
      expect(promptField(wrapper).value).toBe('a cat');
    });
    expect(
      wrapper
        .find(`textarea[placeholder="${w().web.widgets.cParamsPanel.negativePlaceholder}"]`)
        .exists(),
    ).toBe(false);
  });

  it('says so when the frame cannot be read', async () => {
    const { store } = await mounted();
    store.emit({ kind: 'prompt', id: C });
    await until(() => {
      expect(toastTexts()).toContain(w().web.features.compose.promptNotRead);
    });
  });
});
