import { flushPromises } from '@vue/test-utils';
import { nextTick } from 'vue';
import { describe, expect, it, vi } from 'vitest';

import { stubView } from '../../testing/stub-view.ts';
import { A, B, C, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { w } from '../../shared/i18n/index.ts';
import { CARRY_SLOP } from '../../shared/lib/index.ts';
import { press } from './test-dom.ts';
import {
  level,
  lit,
  openZoom,
  picturePx,
  firePointer,
  setupZoom,
  showFrame,
  viewOf,
  wheel,
} from './zoom-dom.ts';

import type { PreviewStudio } from '../../testing/preview-studio.ts';
import type { ZoomOpened } from './zoom-dom.ts';
import type { FrameId } from '@onart/contracts';

setupZoom(stubView);

/** Mounts the preview on `frameId` over a fake studio, which `prepare` may change first (the frames, say). */
const open = async (
  frameId: FrameId = B,
  prepare?: (studio: PreviewStudio) => void,
): Promise<ZoomOpened> => {
  const studio = fakePreviewStudio();
  prepare?.(studio);
  return openZoom(studio, frameId, PREVIEW_IDS);
};

describe('the stage source', () => {
  it('shows the original, with the 768 px preview standing in until it has loaded', async () => {
    const opened = await open(B);
    const picture = opened.wrapper.find('[data-testid="preview-picture"]');
    expect(picture.find('[data-testid="preview-image"]').attributes('src')).toBe(
      '/files/frm_000000000b',
    );
    expect(picture.find('[data-testid="preview-stand-in"]').attributes('src')).toBe(
      '/files/frm_000000000b?w=768',
    );
    await picture.find('[data-testid="preview-image"]').trigger('load');
    await flushPromises();
    expect(picture.find('[data-testid="preview-stand-in"]').exists()).toBe(false);
  });

  it('fetches and decodes the neighbours originals ahead and keeps only the two around the open frame', async () => {
    const loaded: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        set src(url: string) {
          loaded.push(url);
        }
        decode(): Promise<void> {
          return Promise.resolve();
        }
      },
    );
    const opened = await open(B);
    expect(loaded.sort()).toEqual(['/files/frm_000000000a', '/files/frm_000000000c']);
    loaded.length = 0;
    await showFrame(opened, C);
    // C's only neighbour is B; A and C are dropped
    expect(loaded).toEqual(['/files/frm_000000000b']);
    loaded.length = 0;
    await showFrame(opened, B);
    expect(loaded.sort()).toEqual(['/files/frm_000000000a', '/files/frm_000000000c']);
  });

  it('keeps the stand-in of an original the browser holds until decode() resolves, whatever re-renders meanwhile', async () => {
    let decoded: () => void = () => undefined;
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(1024);
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          decoded = resolve;
        }),
    );
    const opened = await open(B);
    const standIn = () => opened.wrapper.find('[data-testid="preview-stand-in"]');
    expect(standIn().exists()).toBe(true);
    // the stage re-renders on every zoom change and resize: none of them may end the stand-in early
    press('Equal');
    await nextTick();
    opened.view.resize(1100, 700);
    await nextTick();
    expect(standIn().exists()).toBe(true);
    decoded();
    await flushPromises();
    expect(standIn().exists()).toBe(false);
  });
});

describe('zoom and pan', () => {
  it('Ctrl+wheel zooms at the cursor and shows the live level, with no segment lit', async () => {
    const opened = await open();
    const scale = picturePx(opened, '--zoom-s');
    const event = wheel(viewOf(opened).element, {
      ctrlKey: true,
      deltaY: -100,
      clientX: 500,
      clientY: 300,
    });
    await nextTick();
    expect(event.defaultPrevented).toBe(true);
    // one event is at most ×1.25
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(scale * 1.25);
    expect(level(opened)).toBe('45%');
    expect(lit(opened)).toEqual([]);
    // the point under the cursor stays under it: the view's centre is the picture's centre
    expect(picturePx(opened, '--zoom-x') + 512 * picturePx(opened, '--zoom-s')).toBeCloseTo(500);
  });

  it('the wheel pans a zoomed picture and Shift+wheel pans it sideways; at fit it does nothing', async () => {
    const opened = await open();
    const before = picturePx(opened, '--zoom-y');
    wheel(viewOf(opened).element, { deltaY: 100 });
    await nextTick();
    expect(picturePx(opened, '--zoom-y')).toBeCloseTo(before);
    press('Digit0', { shiftKey: true });
    await nextTick();
    const y = picturePx(opened, '--zoom-y');
    const x = picturePx(opened, '--zoom-x');
    wheel(viewOf(opened).element, { deltaY: 100 });
    await nextTick();
    expect(picturePx(opened, '--zoom-y')).toBeCloseTo(y - 100);
    wheel(viewOf(opened).element, { deltaY: 10, shiftKey: true });
    await nextTick();
    expect(picturePx(opened, '--zoom-x')).toBeCloseTo(x - 10);
  });

  it('+ and − step by √2 and stop on 100 % when crossing it; the Ctrl zoom chords are the window’s', async () => {
    const opened = await open();
    const fit = picturePx(opened, '--zoom-s');
    const plus = press('Equal');
    await nextTick();
    expect(plus.defaultPrevented).toBe(true);
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(fit * Math.SQRT2);
    expect(level(opened)).toBe('51%');
    expect(press('Equal', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press('Digit0', { ctrlKey: true }).defaultPrevented).toBe(false);
    await nextTick();
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(fit * Math.SQRT2);
    press('Equal');
    await nextTick();
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(fit * 2);
    press('Equal');
    await nextTick();
    // 0.359 · 2√2 = 1.016 would cross 100%: it stops on it
    expect(picturePx(opened, '--zoom-s')).toBe(1);
    expect(lit(opened)).toEqual(['100%']);
    expect(press('Minus', { ctrlKey: true }).defaultPrevented).toBe(false);
    press('Minus');
    await nextTick();
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(1 / Math.SQRT2);
    press('Minus');
    press('Minus');
    press('Minus');
    await nextTick();
    expect(lit(opened)).toEqual([w().web.shared.ui.fit]);
  });

  it('a double-click goes fit → 100 % at the point → fit', async () => {
    const opened = await open();
    const view = viewOf(opened);
    // the touch path ignores a `dblclick` that follows another within its quiet time: two double clicks are apart
    vi.useFakeTimers();
    try {
      await view.trigger('dblclick', { clientX: 500, clientY: 300 });
      expect(lit(opened)).toEqual(['100%']);
      vi.advanceTimersByTime(600);
      await view.trigger('dblclick', { clientX: 500, clientY: 300 });
      expect(lit(opened)).toEqual([w().web.shared.ui.fit]);
      press('Equal');
      await nextTick();
      vi.advanceTimersByTime(600);
      await view.trigger('dblclick');
      expect(lit(opened)).toEqual([w().web.shared.ui.fit]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('follows the view when it resizes: fit stays fit, a zoomed picture keeps its level', async () => {
    const opened = await open();
    opened.view.resize(1400, 800);
    await nextTick();
    expect(lit(opened)).toEqual([w().web.shared.ui.fit]);
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(752 / 1536);
    press('Digit0', { shiftKey: true });
    await nextTick();
    opened.view.resize(900, 500);
    await nextTick();
    expect(lit(opened)).toEqual(['100%']);
  });

  it('puts the picture back on Esc or a right click during a pan, and that Esc leaves the viewer open', async () => {
    const opened = await open();
    const view = viewOf(opened).element;
    press('Digit0', { shiftKey: true });
    await nextTick();
    const y = picturePx(opened, '--zoom-y');
    const cancels = [
      () => press('Escape'),
      () =>
        window.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
    ];
    for (const cancel of cancels) {
      firePointer(view, 'pointerdown', { x: 500, y: 300 });
      firePointer(window, 'pointermove', { x: 500, y: 250 });
      await nextTick();
      expect(picturePx(opened, '--zoom-y')).toBeCloseTo(y - 50);
      cancel();
      await nextTick();
      expect(picturePx(opened, '--zoom-y')).toBeCloseTo(y);
      firePointer(window, 'pointerup', { x: 500, y: 250 });
    }
    expect(opened.wrapper.emitted('close')).toBeUndefined();
  });

  it('pans with a left drag while zoomed (after the press slop), the middle button always, and not at fit with the left', async () => {
    const opened = await open();
    const view = viewOf(opened).element;
    // at fit a left drag does nothing
    firePointer(view, 'pointerdown', { x: 500, y: 300 });
    firePointer(window, 'pointermove', { x: 560, y: 340 });
    firePointer(window, 'pointerup', { x: 560, y: 340 });
    press('Digit0', { shiftKey: true });
    await nextTick();
    const x = picturePx(opened, '--zoom-x');
    const y = picturePx(opened, '--zoom-y');
    firePointer(view, 'pointerdown', { x: 500, y: 300 });
    // under the threshold it is still a click
    firePointer(window, 'pointermove', { x: 500 + CARRY_SLOP - 1, y: 300 });
    await nextTick();
    expect(picturePx(opened, '--zoom-y')).toBeCloseTo(y);
    firePointer(window, 'pointermove', { x: 500, y: 250 });
    firePointer(window, 'pointerup', { x: 500, y: 250 });
    await nextTick();
    expect(picturePx(opened, '--zoom-y')).toBeCloseTo(y - 50);
    expect(picturePx(opened, '--zoom-x')).toBeCloseTo(x);
    // the middle button starts at once and takes the autoscroll away
    const middle = new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      button: 1,
      clientX: 500,
      clientY: 300,
    });
    view.dispatchEvent(middle);
    expect(middle.defaultPrevented).toBe(true);
    firePointer(window, 'pointermove', { x: 500, y: 320 });
    firePointer(window, 'pointerup', { x: 500, y: 320 });
    await nextTick();
    expect(picturePx(opened, '--zoom-y')).toBeCloseTo(y - 30);
  });

  it('does not start a drag on a chevron', async () => {
    const opened = await open();
    press('Digit0', { shiftKey: true });
    await nextTick();
    const y = picturePx(opened, '--zoom-y');
    const chevron = opened.wrapper.find('button[aria-label="Наступний кадр"]').element;
    firePointer(chevron, 'pointerdown', { x: 900, y: 300 });
    firePointer(window, 'pointermove', { x: 900, y: 200 });
    firePointer(window, 'pointerup', { x: 900, y: 200 });
    await nextTick();
    expect(picturePx(opened, '--zoom-y')).toBeCloseTo(y);
  });

  it('keeps the level to a same-size neighbour and fits another size', async () => {
    const opened = await open(B, (studio) => {
      const small = studio.frames.get(C);
      if (small !== undefined) {
        studio.frames.set(C, { ...small, width: 512, height: 512 });
      }
    });
    press('Digit0', { shiftKey: true });
    await nextTick();
    expect(lit(opened)).toEqual(['100%']);
    await showFrame(opened, A);
    expect(lit(opened)).toEqual(['100%']);
    await showFrame(opened, B);
    expect(lit(opened)).toEqual(['100%']);
    await showFrame(opened, C);
    expect(lit(opened)).toEqual([w().web.shared.ui.fit]);
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(552 / 512);
  });
});
