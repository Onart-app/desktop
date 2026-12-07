import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { frameFixture } from '../../testing/fixtures.ts';
import { fakeParamsStudio, holdFrames, savedProfile } from '../../testing/params-studio.ts';
import {
  A,
  B,
  C,
  D,
  cleanUp,
  frameUpdated,
  mountReady,
  nameInput,
  pressGenerate,
  refLabels,
  sliderOf,
  toastTexts,
  typePrompt,
  typeSide,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

const mounted = (studio: ParamsStudio = fakeParamsStudio(), projectId?: null) =>
  mountReady(studio, projectId === undefined ? {} : { projectId });

const press = (slider: ReturnType<typeof sliderOf>, key: string) =>
  slider.trigger('keydown', { key, code: key });
const sizeOf = (wrapper: VueWrapper): string =>
  `${sliderOf(wrapper, 'Ширина').attributes('aria-valuenow') ?? ''}×${sliderOf(wrapper, 'Висота').attributes('aria-valuenow') ?? ''}`;
const tile = (wrapper: VueWrapper, ratio: string) => {
  const found = wrapper.findAll('.c-segmented__item').find((one) => one.text() === ratio);
  if (found === undefined) {
    throw new Error(`no format tile ${ratio}`);
  }
  return found;
};
const profileKey = async (code: string): Promise<void> => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code, altKey: true, bubbles: true }));
  await nextTick();
};

describe('the format row without a size select', () => {
  it('keeps the long side the sliders set: a square at 2048 → 16:9 → the square is 2048 × 2048 again', async () => {
    const { wrapper } = await mounted();
    await profileKey('Digit3');
    expect(sizeOf(wrapper)).toBe('2048×2048');
    await tile(wrapper, '16:9').trigger('click');
    expect(sizeOf(wrapper)).toBe('2048×1152');
    await tile(wrapper, '1:1').trigger('click');
    expect(sizeOf(wrapper)).toBe('2048×2048');
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.detail);
  });

  it('holds the profile area while no slider moved: 1024 → 1360 × 765 → 1024', async () => {
    const { wrapper } = await mounted();
    await tile(wrapper, '16:9').trigger('click');
    expect(sizeOf(wrapper)).toBe('1360×765');
    await tile(wrapper, '1:1').trigger('click');
    expect(sizeOf(wrapper)).toBe('1024×1024');
  });

  it('gives the area back when a profile is applied after a slider', async () => {
    const { wrapper } = await mounted();
    await press(sliderOf(wrapper, 'Ширина'), 'End');
    await profileKey('Digit2');
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);
    expect(sizeOf(wrapper)).toBe('1024×1024');
    await tile(wrapper, '16:9').trigger('click');
    expect(sizeOf(wrapper)).toBe('1360×765');
  });

  it('works from the long side a slider set, in every direction, and never writes it back', async () => {
    const { wrapper, studio } = await mounted();
    await tile(wrapper, '16:9').trigger('click');
    await press(sliderOf(wrapper, 'Ширина'), 'ArrowRight');
    expect(sizeOf(wrapper)).toBe('1361×766');
    await tile(wrapper, '1:1').trigger('click');
    expect(sizeOf(wrapper)).toBe('1361×1361');
    await tile(wrapper, '9:16').trigger('click');
    expect(sizeOf(wrapper)).toBe('766×1361');
    await tile(wrapper, '16:9').trigger('click');
    expect(sizeOf(wrapper)).toBe('1361×766');
    await typePrompt(wrapper, 'банер');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]?.aspect).toEqual({ width: 1361, height: 766 });
  });

  it('never makes the profile «Свій» by a ratio, and does by a slider', async () => {
    const { wrapper } = await mounted();
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);
    await tile(wrapper, '16:9').trigger('click');
    await tile(wrapper, '3:4').trigger('click');
    await tile(wrapper, '1:1').trigger('click');
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);
    expect(sizeOf(wrapper)).toBe('1024×1024');

    await press(sliderOf(wrapper, 'Ширина'), 'ArrowRight');
    expect(nameInput(wrapper).element.value).toBe('');
    expect(nameInput(wrapper).attributes('placeholder')).toBe(
      w().web.widgets.cParamsPanel.profile.custom,
    );
    // a ratio change keeps it «Свій» on the new long side, and a double click on a slider brings the profile back
    await tile(wrapper, '16:9').trigger('click');
    expect(nameInput(wrapper).element.value).toBe('');
    await sliderOf(wrapper, 'Ширина').trigger('dblclick');
    expect(sizeOf(wrapper)).toBe('1360×765');
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);
  });

  it('opens a saved profile at the base it holds, and a ratio change leaves it as it was saved', async () => {
    const studio = fakeParamsStudio();
    studio.profiles.push(
      savedProfile(1, 'Small', {
        steps: 30,
        cfg: 1,
        cfgWithNegative: 3,
        longSide: 512,
      }),
    );
    const { wrapper } = await mounted(studio);
    await profileKey('Digit4');
    expect(nameInput(wrapper).element.value).toBe('Small');
    expect(sizeOf(wrapper)).toBe('512×512');
    await tile(wrapper, '16:9').trigger('click');
    expect(sizeOf(wrapper)).toBe('688×387');
    await tile(wrapper, '1:1').trigger('click');
    expect(sizeOf(wrapper)).toBe('512×512');
    expect(nameInput(wrapper).element.value).toBe('Small');
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`).exists(),
    ).toBe(false);
  });

  it('shows the size the studio gives an edit on the sliders, and sends the proportion as the reference’s', async () => {
    const { wrapper, store, studio } = await mounted(holdFrames(fakeParamsStudio(), [A, B, C, D]));
    await tile(wrapper, '16:9').trigger('click');
    // a reference made the base of an edit: the frame takes its proportion from it
    store.emit({ kind: 'ref', ids: [A] });
    await nextTick();
    await wrapper.get('[data-testid="edit-toggle"]').trigger('click');

    await until(() => {
      expect(sizeOf(wrapper)).toBe('1280×768');
    });

    await typePrompt(wrapper, 'банер');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    // the proportion is the reference's: the request and the size preview carry no aspect
    expect(studio.submitted[0]).toMatchObject({ mode: 'edit' });
    expect(studio.submitted[0]).not.toHaveProperty('aspect');
    expect(studio.sized.at(-1)).toMatchObject({ mode: 'edit' });
    expect(studio.sized.at(-1)).not.toHaveProperty('aspect');
  });

  it('shows no size for an edit until the studio has sized its base: two empty tracks, then the base’s own size', async () => {
    const studio = holdFrames(fakeParamsStudio(), [A, B, C, D]);
    let open!: () => void;
    studio.sizeGate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { wrapper, store } = await mounted(studio);
    store.emit({ kind: 'ref', ids: [A] });
    await nextTick();
    await wrapper.get('[data-testid="edit-toggle"]').trigger('click');
    await until(() => {
      expect(studio.sized.length).toBeGreaterThan(0);
    });
    // the studio has not answered: no slider reads the draft's own default for a picture it does not size
    expect(wrapper.find('[data-testid="size-wait"]').exists()).toBe(true);
    expect(wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.width}"]`).exists()).toBe(
      false,
    );
    expect(wrapper.get('[data-testid="size-cells"]').attributes('aria-busy')).toBe('true');

    open();
    await until(() => {
      expect(sizeOf(wrapper)).toBe('1280×768');
    });
    expect(wrapper.find('[data-testid="size-wait"]').exists()).toBe(false);
  });

  it('stops waiting for the base’s size when the studio refuses it: the sliders show the draft’s size', async () => {
    const studio = holdFrames(fakeParamsStudio(), [A, B, C, D]);
    let refuse!: (reason: Error) => void;
    studio.sizeGate = new Promise<void>((_, reject) => {
      refuse = reject;
    });
    const { wrapper, store } = await mounted(studio);
    store.emit({ kind: 'ref', ids: [A] });
    await nextTick();
    await wrapper.get('[data-testid="edit-toggle"]').trigger('click');
    await until(() => {
      expect(wrapper.find('[data-testid="size-wait"]').exists()).toBe(true);
    });
    refuse(new Error('no size'));
    await until(() => {
      expect(wrapper.find('[data-testid="size-wait"]').exists()).toBe(false);
    });
    expect(wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.width}"]`).exists()).toBe(
      true,
    );
  });

  it('keeps a size the user typed in an edit even when it is the profile’s own', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A, { width: 1000, height: 1000 }));
    const { wrapper, store } = await mounted(holdFrames(studio, [A, B, C, D]));
    store.emit({ kind: 'ref', ids: [A] });
    await nextTick();
    await wrapper.get('[data-testid="edit-toggle"]').trigger('click');
    await until(() => {
      expect(sizeOf(wrapper)).toBe('1280×768');
    });
    await typeSide(wrapper, 'Ширина', '1024');
    expect(sizeOf(wrapper)).toBe('1024×1024');
  });

  it('keeps the base of a slider that landed on the profile’s own size when a tile is pressed after it, not the edit’s seed', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A, { width: 1000, height: 1000 }));
    const { wrapper, store } = await mounted(holdFrames(studio, [A, B, C, D]));
    store.emit({ kind: 'ref', ids: [A] });
    await nextTick();
    await wrapper.get('[data-testid="edit-toggle"]').trigger('click');
    await until(() => {
      expect(sizeOf(wrapper)).toBe('1280×768');
    });
    await typeSide(wrapper, 'Ширина', '1024');
    expect(sizeOf(wrapper)).toBe('1024×1024');
    await tile(wrapper, '16:9').trigger('click');
    expect(sizeOf(wrapper)).toBe('1024×576');
  });

  it('sends the ratio pressed in an edit, and asks the studio for the size with it', async () => {
    const { wrapper, store, studio } = await mounted(holdFrames(fakeParamsStudio(), [A, B, C, D]));
    store.emit({ kind: 'ref', ids: [A] });
    await nextTick();
    await wrapper.get('[data-testid="edit-toggle"]').trigger('click');
    await until(() => {
      expect(sizeOf(wrapper)).toBe('1280×768');
    });
    await tile(wrapper, '1:1').trigger('click');
    await until(() => {
      expect(studio.sized.at(-1)).toMatchObject({ mode: 'edit', aspect: '1:1' });
    });
    await typePrompt(wrapper, 'квадрат');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ mode: 'edit', aspect: '1:1' });
  });

  /** The panel in an edit on the reference `A`. */
  const editOn = async (studio: ParamsStudio, projectId?: null) => {
    const panel = await mounted(studio, projectId);
    panel.store.emit({ kind: 'ref', ids: [A] });
    await nextTick();
    await panel.wrapper.get('[data-testid="edit-toggle"]').trigger('click');
    return panel;
  };

  it('lets a reference whose frame was purged leave the panel, asked about nowhere, with no toast', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A, { status: 'purged' }));
    const { wrapper } = await editOn(studio);
    const added = toastTexts();
    await until(() => {
      expect(refLabels(wrapper)).toEqual([]);
    });
    expect(studio.sized).toEqual([]);
    expect(toastTexts()).toEqual(added);
  });

  it('lets a reference already sized leave when its frame is purged, and the size with it', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A));
    const { wrapper, queryClient } = await editOn(studio);
    await until(() => {
      expect(sizeOf(wrapper)).toBe('1280×768');
    });
    const asked = studio.sized.length;
    // the purge: the studio now says «purged», and `frame.updated` makes the record read again
    studio.frames.set(A, frameFixture(A, { status: 'purged' }));
    await frameUpdated(queryClient);
    await until(() => {
      expect(refLabels(wrapper)).toEqual([]);
    });
    expect(studio.sized).toHaveLength(asked);
  });

  it('lets a reference past the ones the mode uses leave alone when its frame is purged: the one behind it stays', async () => {
    const studio = holdFrames(fakeParamsStudio(), [A, B, C, D]);
    const { wrapper, store, queryClient } = await mounted(studio);
    store.emit({ kind: 'ref', ids: [A, B, C] });
    await nextTick();
    await until(() => {
      expect(refLabels(wrapper)).toHaveLength(3);
    });
    studio.frames.set(B, frameFixture(B, { status: 'purged' }));
    await frameUpdated(queryClient);
    await until(() => {
      expect(refLabels(wrapper)).toHaveLength(2);
    });
    await queryClient.invalidateQueries();
    await nextTick();
    expect(refLabels(wrapper)).toHaveLength(2);
  });

  it('keeps a reference whose record could not be read: only the studio’s word removes it', async () => {
    const studio = fakeParamsStudio();
    let asked = 0;
    studio.client.frames.get = () => {
      asked += 1;
      return Promise.reject(new Error('Failed to fetch'));
    };
    const { wrapper } = await editOn(studio);
    await until(() => {
      expect(asked).toBeGreaterThan(1);
    });
    await nextTick();
    expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.base]);
  });

  it('keeps a reference whose frame is only in the trash', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A, { status: 'trashed' }));
    const { wrapper } = await editOn(studio);
    await until(() => {
      expect(studio.sized.length).toBeGreaterThan(0);
    });
    expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.base]);
  });

  it('keeps a reference that is another project’s', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A, { projectId: 'prj_0000000009' }));
    const { wrapper } = await editOn(studio);
    await until(() => {
      expect(studio.sized.length).toBeGreaterThan(0);
    });
    await nextTick();
    expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.base]);
  });

  it('lets a reference gone with its project leave a view with no project too', async () => {
    const { wrapper } = await editOn(fakeParamsStudio(), null);
    await until(() => {
      expect(refLabels(wrapper)).toEqual([]);
    });
  });

  it('gives the size in a view with no project («Обране», a collection), asked in the reference’s own project', async () => {
    const studio = fakeParamsStudio();
    studio.frames.set(A, frameFixture(A, { projectId: 'prj_0000000009' }));
    const { wrapper } = await editOn(studio, null);
    await until(() => {
      expect(sizeOf(wrapper)).toBe('1280×768');
    });
    expect(studio.sized.at(-1)).toMatchObject({ projectId: 'prj_0000000009', refs: [A] });
  });
});
