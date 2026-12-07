import { flushPromises } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { stubView } from '../../../testing/stub-view.ts';
import { find, finger, IMAGES, loaded, open, setupViewer, style } from './viewer-dom.ts';

import type { Options } from './viewer-dom.ts';
import type { ViewerImage } from './viewer-image.ts';

setupViewer();

/** A viewer over a 400 × 800 stage with no padding. */
const openOnPhone = (options: Options = {}) => {
  stubView(400, 800, { x: 0, y: 0 });
  return open({ ...options, phone: true });
};

describe('c-image-viewer on the phone', () => {
  const PHONE_IMAGES: ViewerImage[] = IMAGES.map((image) => ({
    ...image,
    src: `${image.src}?w=1600`,
  }));
  const centre = { x: 200, y: 400 };

  const openPhone = async () => {
    const opened = await openOnPhone({ images: PHONE_IMAGES });
    loaded('/hub/images/0?w=256', 256, 171);
    loaded('/hub/images/0?w=1600', 1600, 1067);
    await flushPromises();
    return opened;
  };

  it('goes back with «Назад»', async () => {
    const { wrapper } = await openPhone();
    await wrapper.find('.c-viewer-phone__slot').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('zooms in at a double tap and back to fit at the next', async () => {
    const { wrapper } = await openPhone();
    const stage = find(wrapper, 'viewer-stage').element;
    const fit = style(wrapper, '--zoom-s');
    const tap = (t: number): void => {
      finger(stage, 'pointerdown', centre, { t });
      finger(stage, 'pointerup', centre, { t: t + 40 });
    };
    tap(0);
    tap(150);
    await nextTick();
    expect(style(wrapper, '--zoom-s')).toBeGreaterThan(fit);
    tap(1000);
    tap(1150);
    await nextTick();
    expect(style(wrapper, '--zoom-s')).toBeCloseTo(fit);
  });

  it('zooms with a pinch', async () => {
    const { wrapper } = await openPhone();
    const stage = find(wrapper, 'viewer-stage').element;
    const fit = style(wrapper, '--zoom-s');
    finger(stage, 'pointerdown', { x: 180, y: 400 }, { t: 0, id: 1 });
    finger(stage, 'pointerdown', { x: 220, y: 400 }, { t: 10, id: 2 });
    finger(stage, 'pointermove', { x: 100, y: 400 }, { t: 100, id: 1 });
    finger(stage, 'pointermove', { x: 300, y: 400 }, { t: 101, id: 2 });
    await nextTick();
    expect(style(wrapper, '--zoom-s')).toBeGreaterThan(fit * 2);
    finger(stage, 'pointerup', { x: 100, y: 400 }, { t: 200, id: 1 });
    finger(stage, 'pointerup', { x: 300, y: 400 }, { t: 201, id: 2 });
  });

  it('holds the zoom while only the stand-in is known', async () => {
    const { wrapper } = await openOnPhone({ images: PHONE_IMAGES });
    loaded('/hub/images/0?w=256', 256, 171);
    await flushPromises();
    const stage = find(wrapper, 'viewer-stage').element;
    const fit = style(wrapper, '--zoom-s');
    for (const t of [0, 150]) {
      finger(stage, 'pointerdown', centre, { t });
      finger(stage, 'pointerup', centre, { t: t + 40 });
    }
    await nextTick();
    expect(style(wrapper, '--zoom-s')).toBe(fit);
    loaded('/hub/images/0?w=1600', 1600, 1067);
    await flushPromises();
    expect(style(wrapper, '--picture-w')).toBe(1600);
  });
});
