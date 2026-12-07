import { nextTick } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { press } from './test-dom.ts';
import { stubView } from '../../testing/stub-view.ts';
import { A, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { keyup, openZoom, picturePx, firePointer, setupZoom, viewOf } from './zoom-dom.ts';

import type { ZoomOpened } from './zoom-dom.ts';

setupZoom(stubView);

/** Mounts the preview on the first frame over a fake studio. */
const open = (): Promise<ZoomOpened> => openZoom(fakePreviewStudio(), A, PREVIEW_IDS);

/** Whether the side panel is hidden: «На всю область» is on. */
const isFull = (opened: ZoomOpened): boolean =>
  opened.wrapper.find('.c-preview__box_full').exists();

describe('Space', () => {
  describe('zoomed', () => {
    let now = 0;
    beforeEach(() => {
      now = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
    });

    it('arms on the keydown and switches «На всю область» on a quick keyup', async () => {
      const opened = await open();
      const { wrapper } = opened;
      press('Digit0', { shiftKey: true });
      await nextTick();
      expect(press('Space').defaultPrevented).toBe(true);
      expect(isFull(opened)).toBe(false);
      expect(wrapper.find('.c-image-stage__view_grab').exists()).toBe(true);
      now += 120;
      keyup('Space');
      await nextTick();
      expect(isFull(opened)).toBe(true);
      expect(wrapper.emitted('close')).toBeUndefined();
      expect(wrapper.find('.c-image-stage__view_grab').exists()).toBe(true);
    });

    it('does not switch on the keyup of a hold, and swallows the repeats', async () => {
      const opened = await open();
      press('Digit0', { shiftKey: true });
      await nextTick();
      press('Space');
      now += 300;
      expect(press('Space', { repeat: true }).defaultPrevented).toBe(true);
      now += 300;
      keyup('Space');
      await nextTick();
      expect(isFull(opened)).toBe(false);
    });

    it('pans with Space + a drag, and the keyup after the drag does not switch', async () => {
      const opened = await open();
      press('Digit0', { shiftKey: true });
      await nextTick();
      press('Space');
      const y = picturePx(opened, '--zoom-y');
      firePointer(viewOf(opened).element, 'pointerdown', { x: 500, y: 300 });
      firePointer(window, 'pointermove', { x: 500, y: 240 });
      firePointer(window, 'pointerup', { x: 500, y: 240 });
      await nextTick();
      expect(picturePx(opened, '--zoom-y')).toBeCloseTo(y - 60);
      now += 100;
      keyup('Space');
      await nextTick();
      expect(isFull(opened)).toBe(false);
      // disarmed: the next Space press at a zoomed level arms again, and a quick tap switches
      press('Space');
      now += 50;
      keyup('Space');
      await nextTick();
      expect(isFull(opened)).toBe(true);
    });
  });
});
