import { nextTick } from 'vue';
import { describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { stubView } from '../../testing/stub-view.ts';
import { B, C, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { press } from './test-dom.ts';
import { level, lit, openZoom, picturePx, setupZoom, viewOf } from './zoom-dom.ts';

import type { ZoomOpened } from './zoom-dom.ts';

setupZoom(stubView);

/** Mounts the preview on C, which is 512 × 512, so in the stubbed 920 × 552 room it fits at 108%. */
const openSmall = async (): Promise<ZoomOpened> => {
  const studio = fakePreviewStudio();
  const small = studio.frames.get(C);
  if (small !== undefined) {
    studio.frames.set(C, { ...small, width: 512, height: 512 });
  }
  return openZoom(studio, C, PREVIEW_IDS);
};

const actualItem = (opened: ZoomOpened) =>
  opened.wrapper.findAll('.c-image-stage__foot .c-segmented button')[1];

describe('a frame that fits at more than 100%', () => {
  it('dims «100%» and keeps every route to it inert, instead of a live control that does nothing', async () => {
    const opened = await openSmall();
    expect(actualItem(opened)?.attributes('aria-disabled')).toBe('true');
    await actualItem(opened)?.trigger('click');
    press('Digit0', { shiftKey: true });
    await nextTick();
    expect(lit(opened)).toEqual([w().web.shared.ui.fit]);
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(552 / 512);
  });

  it('turns «100%» live again when a resize makes room for it, and a double-click goes to 200 % at fit', async () => {
    const opened = await openSmall();
    vi.useFakeTimers();
    try {
      await viewOf(opened).trigger('dblclick', { clientX: 500, clientY: 300 });
      expect(picturePx(opened, '--zoom-s')).toBe(2);
      expect(level(opened)).toBe('200%');
      // the touch path ignores a `dblclick` that follows another within its quiet time
      vi.advanceTimersByTime(600);
      await viewOf(opened).trigger('dblclick');
    } finally {
      vi.useRealTimers();
    }
    expect(lit(opened)).toEqual([w().web.shared.ui.fit]);
    opened.view.resize(400, 300);
    await nextTick();
    expect(actualItem(opened)?.attributes('aria-disabled')).toBeUndefined();
    await actualItem(opened)?.trigger('click');
    expect(lit(opened)).toEqual(['100%']);
  });

  it('keeps «100%» live and the double-click at 100 % for a frame that fits below it', async () => {
    const opened = await openZoom(fakePreviewStudio(), B, PREVIEW_IDS);
    expect(actualItem(opened)?.attributes('aria-disabled')).toBeUndefined();
    await viewOf(opened).trigger('dblclick', { clientX: 500, clientY: 300 });
    expect(lit(opened)).toEqual(['100%']);
  });
});
