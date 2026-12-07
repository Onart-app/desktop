import { nextTick } from 'vue';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { stubView } from '../../testing/stub-view.ts';
import { B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { press } from './test-dom.ts';
import { level, lit, openZoom, picturePx, setupZoom } from './zoom-dom.ts';

import type { ZoomOpened } from './zoom-dom.ts';

setupZoom(stubView);

const open = (): Promise<ZoomOpened> => openZoom(fakePreviewStudio(), B, PREVIEW_IDS);

const zoomIn = (opened: ZoomOpened) => opened.wrapper.find('[data-testid="preview-zoom-in"]');
const zoomOut = (opened: ZoomOpened) => opened.wrapper.find('[data-testid="preview-zoom-out"]');
const disabled = (button: ReturnType<typeof zoomIn>): boolean =>
  button.attributes('disabled') !== undefined;

describe('the footer − and +', () => {
  it('step like the + and − keys: ×√2, stopping on 100 % when crossing it', async () => {
    const opened = await open();
    const fit = picturePx(opened, '--zoom-s');
    await zoomIn(opened).trigger('click');
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(fit * Math.SQRT2);
    expect(level(opened)).toBe('51%');
    await zoomIn(opened).trigger('click');
    await zoomIn(opened).trigger('click');
    // 0.359 · 2√2 = 1.016 would cross 100%: it stops on it
    expect(picturePx(opened, '--zoom-s')).toBe(1);
    expect(lit(opened)).toEqual(['100%']);
    await zoomOut(opened).trigger('click');
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(1 / Math.SQRT2);
  });

  it('rest at the ends: − at fit, + at 1600%', async () => {
    const opened = await open();
    expect(disabled(zoomOut(opened))).toBe(true);
    expect(disabled(zoomIn(opened))).toBe(false);
    await zoomOut(opened).trigger('click');
    expect(lit(opened)).toEqual([w().web.shared.ui.fit]);
    await zoomIn(opened).trigger('click');
    expect(disabled(zoomOut(opened))).toBe(false);
    // 100 % → 1600 % is eight √2 steps
    for (let i = 0; i < 12 && !disabled(zoomIn(opened)); i += 1) {
      await zoomIn(opened).trigger('click');
    }
    expect(disabled(zoomIn(opened))).toBe(true);
    expect(level(opened)).toBe('1600%');
    await zoomIn(opened).trigger('click');
    expect(level(opened)).toBe('1600%');
    // back at fit the − rests again and the + is live
    press('Digit1', { shiftKey: true });
    await nextTick();
    expect(disabled(zoomOut(opened))).toBe(true);
    expect(disabled(zoomIn(opened))).toBe(false);
  });
});
