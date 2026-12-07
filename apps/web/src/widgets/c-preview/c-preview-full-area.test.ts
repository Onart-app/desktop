import { nextTick } from 'vue';
import { describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { stubView } from '../../testing/stub-view.ts';
import { B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { clearOfCorner, fitScale } from '../../shared/ui/index.ts';
import { mounted, press } from './test-dom.ts';
import { lit, openZoom, picturePx, setupZoom } from './zoom-dom.ts';

import type { ZoomOpened } from './zoom-dom.ts';
import { until } from '../../testing/until.ts';

setupZoom(stubView);

/** Mounts the preview on the second frame over a fake studio. */
const open = (): Promise<ZoomOpened> => openZoom(fakePreviewStudio(), B, PREVIEW_IDS);

describe('«На всю область»', () => {
  const side = (opened: ZoomOpened) => opened.wrapper.find('.c-preview-side');
  const hidden = (opened: ZoomOpened): boolean =>
    (side(opened).element as HTMLElement).style.getPropertyValue('display') === 'none';

  it('Space hides the side panel and flips the switch in the stage corner; «Назад» closes; Space again restores', async () => {
    const opened = await open();
    const corner = () => opened.wrapper.find('.c-image-stage__zoom > .c-icon-button:last-child');
    expect(corner().attributes('aria-label')).toBe(w().web.shared.ui.imageStage.fullArea);
    expect(hidden(opened)).toBe(false);
    expect(press('Space').defaultPrevented).toBe(true);
    await nextTick();
    expect(hidden(opened)).toBe(true);
    expect(corner().attributes('aria-label')).toBe(w().web.shared.ui.imageStage.normalView);
    expect(opened.wrapper.find('.c-preview__box_full').exists()).toBe(true);
    await opened.wrapper.find('[data-testid="preview-back"]').trigger('click');
    expect(opened.wrapper.emitted('close')).toHaveLength(1);
    press('Space');
    await nextTick();
    expect(hidden(opened)).toBe(false);
    expect(corner().attributes('aria-label')).toBe(w().web.shared.ui.imageStage.fullArea);
    // neither Space closed the viewer: the one close is «Назад»'s
    expect(opened.wrapper.emitted('close')).toHaveLength(1);
  });

  it('fits the picture again when it leaves «На всю область» by Space or the switch', async () => {
    const opened = await open();
    const leave = {
      // on the zoomed picture a Space press arms a pan, and its quick release is the tap that switches the view
      Space: () => {
        press('Space');
        document.body.dispatchEvent(
          new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }),
        );
      },
      switch: () => opened.wrapper.find('[data-testid="preview-normal-area"]').trigger('click'),
    };
    for (const how of Object.values(leave)) {
      press('Space');
      await nextTick();
      press('Equal');
      await nextTick();
      expect(lit(opened)).toEqual([]);
      await how();
      await nextTick();
      await nextTick();
      expect(lit(opened)).toEqual([w().web.shared.ui.fit]);
    }
  });

  it('keeps the unsent comment draft of the side panel while it is hidden', async () => {
    const opened = await open();
    const field = opened.wrapper.find('[data-testid="preview-comment"] textarea');
    await field.setValue('a draft');
    press('Space', {});
    await nextTick();
    expect((field.element as HTMLTextAreaElement).value).toBe('a draft');
  });

  it('is remembered in this browser, as {"full":true}, and survives a remount', async () => {
    const first = await open();
    press('Space');
    await nextTick();
    expect(localStorage.getItem('onart.preview')).toBe('{"full":true}');
    first.wrapper.unmount();
    mounted.splice(0);
    const second = await open();
    expect(hidden(second)).toBe(true);
    press('Space');
    await nextTick();
    expect(localStorage.getItem('onart.preview')).toBe('{"full":false}');
  });

  it('C shows the side panel again and focuses the comment field', async () => {
    const opened = await open();
    press('Space');
    await nextTick();
    expect(hidden(opened)).toBe(true);
    press('KeyC');
    await nextTick();
    expect(hidden(opened)).toBe(false);
    await until(() => {
      expect(document.activeElement instanceof HTMLTextAreaElement).toBe(true);
    });
    expect(localStorage.getItem('onart.preview')).toBe('{"full":false}');
  });

  it('Esc closes the preview in either mode', async () => {
    const normal = await open();
    press('Escape');
    expect(normal.wrapper.emitted('close')).toHaveLength(1);
    normal.wrapper.unmount();
    mounted.splice(0);
    const full = await open();
    press('Space');
    await nextTick();
    expect(hidden(full)).toBe(true);
    press('Escape');
    expect(full.wrapper.emitted('close')).toHaveLength(1);
  });
});

describe('the picture clear of the floating boxes', () => {
  /** The 1440 × 844 view of a 1440 × 900 window less the footer, padded 40 × 24 as the normal view is. */
  const view = { width: 1440, height: 844, insetX: 40, insetY: 24 };
  /** «Назад» at the view's top-left: 32 px wide at 20 px from the edge, 10 px from the top. */
  const left = { side: 'left', reach: 20 + 32 + 10, room: 10 + 32 + 10 } as const;
  /** The view switch at the top-right: the same box. */
  const right = { side: 'right', reach: 20 + 32 + 10, room: 10 + 32 + 10 } as const;
  const corners = [left, right];

  it('fits a portrait picture against the normal padding: at least as large as without the buttons', () => {
    const portrait = { width: 1536, height: 2048 };
    const fitted = clearOfCorner({ view, corners }, portrait);
    expect(fitted).toBe(view);
    const scale = fitScale(portrait, fitted);
    expect(portrait.width * scale).toBeGreaterThanOrEqual(597);
    expect(portrait.height * scale).toBeGreaterThanOrEqual(796);
  });

  it("fits again with the buttons' room above and below when the box would reach into either", () => {
    const wide = { width: 1920, height: 1080 };
    for (const one of [[left], [right], corners]) {
      const fitted = clearOfCorner({ view, corners: one }, wide);
      expect(fitted).toEqual({ ...view, insetY: left.room, insetBottom: left.room });
      const scale = fitScale(wide, fitted);
      expect((view.height - wide.height * scale) / 2).toBeGreaterThanOrEqual(left.room);
    }
  });

  it('takes the larger room when the buttons differ, and only of the ones the box reaches', () => {
    const wide = { width: 1920, height: 1080 };
    const tall = { ...right, room: 80 };
    expect(clearOfCorner({ view, corners: [left, tall] }, wide).insetY).toBe(80);
    // a narrow picture reaches neither button, so the room of the one beside it does not matter
    const narrow = { width: 600, height: 1200 };
    expect(clearOfCorner({ view, corners: [left, tall] }, narrow)).toBe(view);
  });

  describe('boxes at the bottom (the readout and the group in the full view)', () => {
    /** The readout at the bottom-left and the zoom group at the bottom-right: 10 px up, 20 px in, 32 px tall. */
    const readout = { side: 'left', reach: 20 + 120 + 10, room: 10 + 32 + 10 } as const;
    const group = { side: 'right', reach: 20 + 230 + 10, room: 10 + 32 + 10 } as const;
    const wide = { width: 1920, height: 1080 };

    it('fits again with the same room above and below when the box would reach a bottom one', () => {
      for (const one of [[readout], [group], [readout, group]]) {
        const fitted = clearOfCorner({ view, corners: one }, wide);
        expect(fitted).toEqual({ ...view, insetY: readout.room, insetBottom: readout.room });
        expect((view.height - wide.height * fitScale(wide, fitted)) / 2).toBeGreaterThanOrEqual(
          readout.room,
        );
      }
    });

    it('leaves a picture that stays clear of the bottom boxes alone, and a narrow one beside them', () => {
      expect(clearOfCorner({ view, corners: [readout, group] }, { width: 2400, height: 800 })).toBe(
        view,
      );
      expect(clearOfCorner({ view, corners: [readout, group] }, { width: 600, height: 1200 })).toBe(
        view,
      );
    });
  });

  it('leaves the view alone when there is no button, or the buttons fit in the padding already', () => {
    const wide = { width: 1920, height: 1080 };
    expect(clearOfCorner({ view, corners: [] }, wide)).toBe(view);
    expect(clearOfCorner({ view: { ...view, insetY: 60 }, corners }, wide).insetY).toBe(60);
  });

  it('measures «Назад» in the DOM in the normal view and nothing in the full one, which draws the picture alone', async () => {
    // the view's rect follows its size; the boxes stand 20 px from the edges and 10 px from the top or the bottom
    const size = { width: 1000, height: 600 };
    const box = (left: number): DOMRect =>
      ({ left, top: 10, right: left + 32, bottom: 42, width: 32, height: 32 }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.matches('.c-image-stage__view')) {
        return { left: 0, top: 0, right: size.width, bottom: size.height, ...size } as DOMRect;
      }
      if (this.matches('.c-image-stage__back')) {
        return box(20);
      }
      if (this.matches('.c-image-stage__zoom')) {
        const bottom = size.height - 10;
        return {
          left: size.width - 52,
          top: bottom - 32,
          right: size.width - 20,
          bottom,
          width: 32,
          height: 32,
        } as DOMRect;
      }
      return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } as DOMRect;
    });
    const opened = await open();
    // 1024 × 1536 in a 1000 × 600 view: 552 px tall at the normal padding, nowhere near the buttons
    const normal = picturePx(opened, '--zoom-s');
    expect(normal).toBeCloseTo(552 / 1536, 4);
    press('Space');
    await nextTick();
    await nextTick();
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(normal, 4);
    // a narrow window: the full view floats nothing, so the portrait keeps the plain padding, whatever stands at the corners
    size.width = 460;
    opened.view.resize(460, 600);
    await nextTick();
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(normal, 4);
    // none of the extras, the zoom group included, is reachable in the full view, and the keys still zoom
    for (const id of ['preview-back', 'preview-normal-area', 'preview-zoom-in']) {
      const extra = opened.wrapper.find(`[data-testid="${id}"]`).element;
      expect(extra.closest('[inert]'), id).not.toBeNull();
    }
    press('Equal');
    await nextTick();
    expect(picturePx(opened, '--zoom-s')).toBeGreaterThan(normal);
    // the normal view has «Назад» instead: the portrait's box reaches it too (on the zoomed picture the Space tap is its release)
    press('Space');
    document.body.dispatchEvent(
      new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }),
    );
    await nextTick();
    await nextTick();
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo((600 - 2 * 52) / 1536, 4);
    size.width = 1000;
    opened.view.resize(1000, 600);
    await nextTick();
    expect(picturePx(opened, '--zoom-s')).toBeCloseTo(552 / 1536, 4);
  });
});
