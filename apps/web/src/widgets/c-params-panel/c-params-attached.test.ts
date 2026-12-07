import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { frameFixture } from '../../testing/fixtures.ts';
import { qwenInfo, withAreaMode } from '../../testing/fake-models.ts';
import { fakeParamsStudio, holdFrames, loraEntry } from '../../testing/params-studio.ts';
import { clearToasts } from '../../shared/ui/index.ts';
import { until } from '../../testing/until.ts';
import {
  A,
  badgeOf,
  B,
  cellOf,
  cleanUp,
  mountReady,
  pickRow,
  promptField,
  refLabels,
  toastTexts,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

import type { ModelInfo } from '@onart/contracts';

afterEach(() => {
  cleanUp();
  vi.restoreAllMocks();
});

const BRAND = 'styles/brand.safetensors';

/** A studio with one LoRA in its catalog. */
function studioWithLora() {
  const studio = fakeParamsStudio();
  studio.loras = [loraEntry(BRAND, { label: 'brand' })];
  return studio;
}

describe('removing an attached item', () => {
  it('takes a LoRA off with «Скасувати», which brings it back at its place with the strength it had', async () => {
    const { wrapper } = await mountReady(studioWithLora());
    const draft = useDraftStore();
    draft.loras = [
      { name: 'other.safetensors', strength: 1 },
      { name: BRAND, strength: 0.65 },
    ];
    await flushPromises();

    await wrapper.get('.c-lora-row .c-chip:last-child .c-chip__remove').trigger('click');
    expect(draft.loras.map((one) => one.name)).toEqual(['other.safetensors']);
    expect(toastTexts()).toContain(w().web.features.compose.removed('brand'));

    undoLastToast();
    await flushPromises();
    expect(draft.loras).toEqual([
      { name: 'other.safetensors', strength: 1 },
      { name: BRAND, strength: 0.65 },
    ]);
  });

  it('takes the style chip off with «Скасувати», which brings the style back whole', async () => {
    const { wrapper } = await mountReady(fakeParamsStudio());
    const draft = useDraftStore();
    draft.style = 'watercolour, soft edges';
    await flushPromises();

    await wrapper.get('[data-testid="style-chip"] .c-chip__remove').trigger('click');
    expect(draft.style).toBe('');
    expect(
      toastTexts().some((text) => text.startsWith(w().web.entities.environment.uvPhases.removed)),
    ).toBe(true);

    undoLastToast();
    await flushPromises();
    expect(draft.style).toBe('watercolour, soft edges');
  });

  it('switches edit mode off with the base, and «Скасувати» brings back both', async () => {
    const { wrapper, store } = await mountReady(holdFrames(fakeParamsStudio(), [A, B]));
    const draft = useDraftStore();
    store.emit({ kind: 'ref', ids: [A, B] });
    await until(() => {
      expect(refLabels(wrapper)).toHaveLength(2);
    });
    draft.base = true;
    await flushPromises();
    expect(refLabels(wrapper)).toEqual([
      w().web.features.compose.chip.base,
      w().web.features.compose.chip.image(2),
    ]);

    await badgeOf(wrapper, 0)?.trigger('click');
    await flushPromises();
    expect(draft.base).toBe(false);
    expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.image(1)]);

    undoLastToast();
    await flushPromises();
    expect(draft.base).toBe(true);
    expect(refLabels(wrapper)).toEqual([
      w().web.features.compose.chip.base,
      w().web.features.compose.chip.image(2),
    ]);
  });
});

describe('«Правити»', () => {
  it('selects the prompt’s old words so the instruction replaces them, and «Скасувати» brings them back', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A));
    const { wrapper, store } = await mountReady(studio);
    const draft = useDraftStore();
    await typePrompt(wrapper, 'a cat on the roof');
    const select = vi.spyOn(HTMLTextAreaElement.prototype, 'select');
    expect(wrapper.get('[data-testid="generate"]').text()).toContain(w().common.generate);

    store.emit({ kind: 'edit', id: A });
    await until(() => {
      expect(draft.base).toBe(true);
    });
    await flushPromises();
    expect(select).toHaveBeenCalled();
    expect(wrapper.get('.c-prompt-fields__label').text()).toBe(
      w().web.widgets.cParamsPanel.whatToChange,
    );
    expect(wrapper.get('[data-testid="generate"]').text()).toContain(w().common.change);

    // the instruction typed over the selection replaces the old prompt
    await typePrompt(wrapper, 'make it night');
    expect(promptField(wrapper).value).toBe('make it night');
    undoLastToast();
    await flushPromises();
    expect(draft.base).toBe(false);
    expect(promptField(wrapper).value).toBe('a cat on the roof');
  });

  it('on the frame that already is the base says so and still takes the prompt’s focus', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A));
    const { wrapper, store } = await mountReady(studio);
    const draft = useDraftStore();
    store.emit({ kind: 'edit', id: A });
    await until(() => {
      expect(draft.base).toBe(true);
    });
    await flushPromises();
    (document.activeElement as HTMLElement | null)?.blur();

    store.emit({ kind: 'edit', id: A });
    await flushPromises();
    expect(toastTexts()).toContain(w().common.alreadyBase);
    expect(document.activeElement).toBe(promptField(wrapper));
  });

  it('a version put in as the base replaces the previous one with its area: it is nowhere in the row, and «Скасувати» brings both back', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A));
    studio.frames.set(B, frameFixture(B));
    const { wrapper, store } = await mountReady(studio);
    const draft = useDraftStore();
    const mask = { id: 'ast_000000000d', width: 1024, height: 1536 } as const;
    // his state: version 1 is the base, with its painted area
    store.emit({ kind: 'edit', id: A });
    await until(() => {
      expect(draft.base).toBe(true);
    });
    draft.mask = mask;
    clearToasts(); // the first toast is long gone when he edits the next version
    await flushPromises();

    // the version made from it comes in as the base for the next area edit
    store.emit({ kind: 'edit', id: B });
    await until(() => {
      expect(draft.refs[0]?.id).toBe(B);
    });
    await flushPromises();
    expect(draft.refs.map((ref) => ref.id)).toEqual([B]);
    expect(draft.mask).toBeNull();
    expect(draft.base).toBe(true);
    expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.base]);

    undoLastToast();
    await flushPromises();
    expect(draft.refs.map((ref) => ref.id)).toEqual([A]);
    expect(draft.mask).toEqual(mask);
  });
});

describe('references on a model that takes none', () => {
  /** A studio whose only model is text to image. */
  function textOnly() {
    const studio = fakeParamsStudio();
    studio.models = studio.models.map((model) => ({
      ...model,
      modes: model.modes.filter((mode) => mode.inputs.refs === null && !mode.inputs.init),
    }));
    return studio;
  }

  it('refuses an add, with no circle made', async () => {
    const { wrapper, store } = await mountReady(textOnly());

    store.emit({ kind: 'ref', ids: [A] });
    await flushPromises();
    expect(refLabels(wrapper)).toEqual([]);
  });
});

describe('switching the model', () => {
  it('takes out the base, its area and the references a model with no edit and no references cannot take, once, and «Скасувати» brings the model and all of them back', async () => {
    const studio = holdFrames(fakeParamsStudio(), [A, B]);
    const qwen = qwenInfo();
    // a model that is text to image only: no edit, no area, no references
    const krea: ModelInfo = {
      ...qwen,
      id: 'krea-2',
      name: 'Krea 2',
      modes: qwen.modes.slice(0, 1),
    };
    delete krea.default;
    studio.models = [withAreaMode(qwenInfo()), krea];
    const { wrapper, store } = await mountReady(studio);
    const draft = useDraftStore();
    const mask = { id: 'ast_000000000d', width: 1024, height: 1536 } as const;
    // his state: Qwen-Image 2.1 with a base, its painted area and a reference
    store.emit({ kind: 'ref', ids: [A, B] });
    await until(() => {
      expect(refLabels(wrapper)).toHaveLength(2);
    });
    draft.base = true;
    draft.mask = mask;
    await flushPromises();
    clearToasts();

    await cellOf(wrapper, 'Модель').trigger('click');
    await pickRow('Krea 2');
    await flushPromises();
    expect(draft.modelId).toBe('krea-2');
    expect(draft.refs).toEqual([]);
    expect(draft.base).toBe(false);
    expect(draft.mask).toBeNull();
    expect(refLabels(wrapper)).toEqual([]);
    expect(toastTexts()).toEqual([
      w().web.features.compose.removed(
        [
          w().web.features.compose.chip.base,
          w().common.area,
          w().web.features.compose.refs.lost(1),
        ].join(', '),
      ),
    ]);

    undoLastToast();
    await flushPromises();
    expect(draft.modelId).toBe('qwen-image-2.1');
    expect(draft.refs.map((one) => one.id)).toEqual([A, B]);
    expect(draft.base).toBe(true);
    expect(draft.mask).toEqual(mask);
    expect(refLabels(wrapper)).toEqual([
      w().web.features.compose.chip.base,
      w().common.area,
      w().web.features.compose.chip.image(2),
    ]);
  });

  it('says nothing when the new model takes all the draft holds', async () => {
    const { wrapper, store } = await mountReady(holdFrames(fakeParamsStudio(), [A, B]));
    store.emit({ kind: 'ref', ids: [A, B] });
    await until(() => {
      expect(refLabels(wrapper)).toHaveLength(2);
    });
    clearToasts();
    await cellOf(wrapper, 'Модель').trigger('click');
    await pickRow('Stub (no GPU)');
    await flushPromises();
    expect(useDraftStore().modelId).toBe('stub');
    expect(
      toastTexts().filter((text) => text.startsWith(w().web.entities.environment.uvPhases.removed)),
    ).toEqual([]);
    expect(refLabels(wrapper)).toHaveLength(2);
  });
});
