import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';

import { stubView } from '../../../testing/stub-view.ts';
import CImageStage from './index.vue';
import { clampPan, fitScale, fitted } from './zoom.ts';

import type { VueWrapper } from '@vue/test-utils';

const mounted: VueWrapper[] = [];

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A stage over a 1000 × 600 view with a 92 px room below the picture (the bar's), showing a 2000 × 1000 picture. */
async function open(
  props: Record<string, unknown> = {},
  slots: Record<string, () => unknown> = {},
) {
  stubView(1000, 600, { x: 40, y: 24, bottom: 92 });
  const wrapper = mount(CImageStage, {
    props: {
      itemKey: 'a',
      src: '/a/original',
      size: { width: 2000, height: 1000 },
      counter: '1 / 3',
      hasPrevious: true,
      hasNext: true,
      full: false,
      ...props,
    },
    slots,
    attachTo: document.body,
  });
  mounted.push(wrapper);
  await nextTick();
  return wrapper;
}

const picture = (wrapper: VueWrapper): HTMLElement =>
  wrapper.find('[data-testid="preview-picture"]').element as HTMLElement;
const box = (wrapper: VueWrapper): string[] => {
  const { style } = picture(wrapper);
  return ['--zoom-s', '--zoom-x', '--zoom-y'].map((name) => style.getPropertyValue(name));
};

describe('the picture in a view with room kept below', () => {
  it('fits in what the insets leave and sits centred between them', () => {
    const view = { width: 1000, height: 600, insetX: 40, insetY: 24, insetBottom: 92 };
    const image = { width: 1000, height: 1000 };
    expect(fitScale(image, view)).toBeCloseTo((600 - 24 - 92) / 1000);
    expect(fitted(image, view).y).toBeCloseTo(24);
    // a symmetric view keeps the old centring exactly
    expect(fitted(image, { ...view, insetBottom: 24 }).y).toBe(24);
  });

  it('keeps a picture that fills the width inside the room, centred, and still pans a bigger one edge to edge', () => {
    const view = { width: 1000, height: 600, insetX: 40, insetY: 24, insetBottom: 92 };
    const wide = { width: 2000, height: 1000 };
    const scale = fitScale(wide, view);
    expect(clampPan({ scale, x: 0, y: 0 }, wide, view).y).toBeCloseTo(
      24 + (600 - 24 - 92 - 1000 * scale) / 2,
    );
    expect(clampPan({ scale: 1, x: 0, y: 500 }, wide, view).y).toBe(0);
  });
});

describe('c-image-stage bar', () => {
  it('fits the same picture whether or not a bar is drawn (the room is the view’s, not the bar’s)', async () => {
    const bare = await open({ reserve: true });
    const barred = await open({ reserve: true }, { bar: () => h('span', 'x') });
    expect(box(barred)).toEqual(box(bare));
  });
});
