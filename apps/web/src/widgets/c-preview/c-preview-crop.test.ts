import { describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { fakePreviewStudio, B, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { stubView } from '../../testing/stub-view.ts';
import { until } from '../../testing/until.ts';
import { press, pressOn } from './test-dom.ts';
import { firePointer, openZoom, picturePx, setupZoom, viewOf } from './zoom-dom.ts';

import type { ZoomOpened } from './zoom-dom.ts';

setupZoom(stubView);

const bar = (opened: Pick<ZoomOpened, 'wrapper'>) =>
  opened.wrapper.find('[data-testid="crop-bar"]');
const apply = (opened: Pick<ZoomOpened, 'wrapper'>) =>
  opened.wrapper.find('[data-testid="crop-apply"]');
const sizeOf = (opened: Pick<ZoomOpened, 'wrapper'>): string =>
  opened.wrapper.find('[data-testid="crop-size"]').text();

/** The viewer on frame B, asked for its crop mode by the gallery's row (an intent); resolves once the bar stands. */
async function openCrop(options: { maskMode?: boolean } = {}) {
  const studio = fakePreviewStudio(options);
  const opened = await openZoom(studio, B, PREVIEW_IDS);
  opened.store.emit({ kind: 'crop', id: B });
  await until(() => {
    expect(bar(opened).exists()).toBe(true);
  });
  return { ...opened, calls: studio.calls };
}

/** The screen point of a picture point (the picture is fitted: 1024 × 1536 at the stage's scale). */
function screenOf(opened: ZoomOpened, at: { x: number; y: number }) {
  const scale = picturePx(opened, '--zoom-s');
  return {
    x: picturePx(opened, '--zoom-x') + at.x * scale,
    y: picturePx(opened, '--zoom-y') + at.y * scale,
  };
}

/** Presses at a picture point and drags by (`dx`, `dy`) screen px, as the mouse does. */
async function dragFrom(
  opened: ZoomOpened,
  from: { x: number; y: number },
  dx: number,
  dy: number,
): Promise<void> {
  const start = screenOf(opened, from);
  const view = viewOf(opened).element;
  firePointer(view, 'pointerdown', start);
  await nextTick();
  firePointer(view, 'pointermove', { x: start.x + dx / 2, y: start.y + dy / 2 });
  firePointer(view, 'pointermove', { x: start.x + dx, y: start.y + dy });
  firePointer(view, 'pointerup', { x: start.x + dx, y: start.y + dy });
  await nextTick();
}

/** Drags the bottom right handle by (`dx`, `dy`) screen px; the picture is fitted, so the handle stands at its corner. */
const dragCorner = (opened: ZoomOpened, dx: number, dy: number) =>
  dragFrom(opened, { x: 1024, y: 1536 }, dx, dy);

describe('the crop mode', () => {
  it('starts as the whole picture and refuses «Застосувати» while nothing has changed', async () => {
    const opened = await openCrop();
    expect(sizeOf(opened)).toBe('1024 × 1536px');
    expect(apply(opened).attributes('aria-disabled')).toBe('true');
    // Enter is taken and asks for nothing
    expect(press('Enter').defaultPrevented).toBe(true);
    await nextTick();
    expect(opened.calls.crop).not.toHaveBeenCalled();
    expect(bar(opened).exists()).toBe(true);
  });

  it('cuts exactly the frame that was dragged, leaves the mode; «Скасувати» of its toast trashes the new frame', async () => {
    const opened = await openCrop();
    await dragCorner(opened, -120, -90);
    const [width, height] = sizeOf(opened)
      .replace('px', '')
      .split(' × ')
      .map((part) => Number(part)) as [number, number];
    expect(width).toBeLessThan(1024);
    expect(height).toBeLessThan(1536);
    expect(apply(opened).attributes('aria-disabled')).toBeUndefined();

    await apply(opened).trigger('click');

    await until(() => {
      expect(opened.calls.crop).toHaveBeenCalledWith({
        id: B,
        rect: { left: 0, top: 0, width, height },
      });
    });
    await until(() => {
      expect(bar(opened).exists()).toBe(false);
    });
    document.body.querySelector<HTMLElement>('.c-toast__undo')?.click();
    await until(() => {
      expect(opened.calls.trash).toHaveBeenCalledWith({ ids: ['frm_00000000cc'] });
    });
  });

  it('crops one pixel: no minimum size is invented', async () => {
    const opened = await openCrop();
    await dragCorner(opened, -5000, -5000);
    expect(sizeOf(opened)).toBe('1 × 1px');
    press('Enter');
    await until(() => {
      expect(opened.calls.crop).toHaveBeenCalledWith({
        id: B,
        rect: { left: 0, top: 0, width: 1, height: 1 },
      });
    });
  });

  it('Esc leaves the mode with nothing cut', async () => {
    const opened = await openCrop();
    await dragCorner(opened, -120, -90);
    press('Escape');
    await nextTick();
    expect(bar(opened).exists()).toBe(false);
    expect(opened.calls.crop).not.toHaveBeenCalled();
    expect(opened.wrapper.emitted('close')).toBeUndefined();
  });

  it('Esc in the open sizes shuts them and keeps the typed size; the next Esc leaves the mode', async () => {
    const opened = await openCrop();
    await opened.wrapper.find('[data-testid="crop-size"]').trigger('click');
    const field = opened.wrapper.find('[data-testid="crop-width"] input');
    await field.setValue('300');
    expect(sizeOf(opened)).toMatch(/^300 ×/);
    pressOn(field.element, 'Escape');
    await nextTick();
    expect(opened.wrapper.find('[data-testid="crop-panel"]').exists()).toBe(false);
    expect(bar(opened).exists()).toBe(true);
    expect(sizeOf(opened)).toMatch(/^300 ×/);
    press('Escape');
    await nextTick();
    expect(bar(opened).exists()).toBe(false);
    expect(opened.calls.crop).not.toHaveBeenCalled();
  });

  it('an edge dragged past the picture shows a checkerboard margin and its size outside the frame, and asks the studio for a job', async () => {
    const opened = await openCrop({ maskMode: true });
    await dragCorner(opened, 90, 60);
    const margin = opened.wrapper.find('[data-testid="crop-margin-right"]').text();
    expect(margin).toMatch(/^\+\d+px$/);
    expect(opened.wrapper.find('[data-testid="crop-canvas"]').exists()).toBe(true);
    await apply(opened).trigger('click');
    await until(() => {
      expect(opened.calls.crop).toHaveBeenCalledTimes(1);
    });
    const [input] = opened.calls.crop.mock.calls[0] ?? [];
    expect(input?.rect.width).toBe(1024 + Number(margin.slice(1, -2)));
    expect(input?.rect.left).toBe(0);
    // a job is queued, the frame comes later: the mode ends
    await until(() => {
      expect(bar(opened).exists()).toBe(false);
    });
  });

  it('a drag inside the frame moves the picture and the frame stays', async () => {
    const opened = await openCrop({ maskMode: true });
    await dragFrom(opened, { x: 512, y: 768 }, 60, 30);
    expect(sizeOf(opened)).toBe('1024 × 1536px');
    expect(opened.wrapper.find('[data-testid="crop-plate"]').exists()).toBe(true);
    await apply(opened).trigger('click');
    await until(() => {
      expect(opened.calls.crop).toHaveBeenCalledTimes(1);
    });
    const [input] = opened.calls.crop.mock.calls[0] ?? [];
    // the picture went right and down under the frame: the frame starts before it
    expect(input?.rect.left).toBeLessThan(0);
    expect(input?.rect.top).toBeLessThan(0);
    expect(input?.rect.width).toBe(1024);
    expect(input?.rect.height).toBe(1536);
  });

  it('where no model draws a margin an outward drag stops at the edge and says why', async () => {
    const opened = await openCrop({ maskMode: false });
    await dragCorner(opened, 90, 60);
    expect(sizeOf(opened)).toBe('1024 × 1536px');
    expect(opened.wrapper.find('[data-testid="crop-margin-right"]').exists()).toBe(false);
    expect(document.body.textContent).toContain(w().web.widgets.cPreview.crop.noGrow);
    expect(apply(opened).attributes('aria-disabled')).toBe('true');
  });
});
