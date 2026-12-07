import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { LONG_PRESS_MS } from '../../shared/lib/index.ts';
import { fakeSurfaces } from '../../shared/ui/index.ts';
import { B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { stubView } from '../../testing/stub-view.ts';
import { until } from '../../testing/until.ts';
import { openPhone, pointer, setupPhone, START } from './phone-dom.ts';

setupPhone(stubView);

/** The phone's viewer on B with the area mode on, the mask layer on fakes. */
async function painting() {
  const surfaces = fakeSurfaces();
  const view = await openPhone(fakePreviewStudio({ maskMode: true }), B, PREVIEW_IDS, { surfaces });
  useDraftStore().modelId = 'qwen-image-2.1';
  await until(() => {
    view.store.emit({ kind: 'inpaint', id: B, mask: null });
    expect(view.wrapper.find('[data-testid="area-done"]').exists()).toBe(true);
  });
  return { ...view, surfaces };
}

/** The first surface the layer made is the one on screen: what it holds is painted. */
const painted = (view: Awaited<ReturnType<typeof painting>>): readonly string[] =>
  view.surfaces.made[0]?.painted ?? [];

describe('the area mode on the phone', () => {
  it('paints a stroke with one finger, and the tools stand in the bar with the size over the strip', async () => {
    const view = await painting();
    expect(view.wrapper.find('.c-preview-phone__size').exists()).toBe(true);
    expect(
      view.wrapper.find('[data-testid="preview-float"] [data-testid="area-tools"]').exists(),
    ).toBe(true);
    pointer(view.stage, 'pointerdown', START, { t: 0 });
    pointer(view.stage, 'pointermove', { x: START.x + 40, y: START.y }, { t: 50 });
    pointer(view.stage, 'pointermove', { x: START.x + 80, y: START.y + 20 }, { t: 100 });
    pointer(view.stage, 'pointerup', { x: START.x + 80, y: START.y + 20 }, { t: 150 });
    await nextTick();
    expect(painted(view).length).toBeGreaterThan(0);
    expect(
      view.wrapper.find('[data-testid="area-done"]').attributes('aria-disabled'),
    ).toBeUndefined();
  });

  it('names the brush’s undo arrow and the mode’s cancel apart, so each is found by its own name', async () => {
    const view = await painting();
    const undo = view.wrapper.find('[data-testid="area-undo"]').attributes('aria-label');
    const cancel = view.wrapper.find('[data-testid="area-cancel"]').attributes('aria-label');
    expect(undo).toBe(w().common.undoAct);
    expect(cancel).toBe(w().common.cancel);
    expect(undo).not.toBe(cancel);
  });

  it('lets the swipe between frames and the long press rest while a finger paints', async () => {
    vi.useFakeTimers();
    const view = await painting();
    // a swipe along the screen is a stroke, not a step to the next frame
    pointer(view.stage, 'pointerdown', START, { t: 0 });
    for (let step = 1; step <= 8; step += 1) {
      pointer(view.stage, 'pointermove', { x: START.x - 20 * step, y: START.y }, { t: 20 * step });
    }
    // held still past the long press: no menu
    vi.advanceTimersByTime(LONG_PRESS_MS + 100);
    pointer(view.stage, 'pointerup', { x: START.x - 160, y: START.y }, { t: 400 });
    await nextTick();
    expect(view.wrapper.emitted('open')).toBeUndefined();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(painted(view).length).toBeGreaterThan(0);
  });

  it('keeps the stroke when the browser sends the long press’s menu event mid-stroke', async () => {
    const view = await painting();
    pointer(view.stage, 'pointerdown', START, { t: 0 });
    pointer(view.stage, 'pointermove', { x: START.x + 40, y: START.y }, { t: 50 });
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    view.stage.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    pointer(view.stage, 'pointerup', { x: START.x + 40, y: START.y }, { t: 150 });
    await nextTick();
    expect(painted(view).length).toBeGreaterThan(0);
  });

  it('hands two fingers to the zoom: the first finger’s stroke is called off', async () => {
    const view = await painting();
    pointer(view.stage, 'pointerdown', START, { t: 0, id: 1 });
    pointer(view.stage, 'pointerdown', { x: START.x + 60, y: START.y + 60 }, { t: 10, id: 2 });
    await nextTick();
    pointer(view.stage, 'pointerup', START, { t: 100, id: 1 });
    pointer(view.stage, 'pointerup', { x: START.x + 60, y: START.y + 60 }, { t: 101, id: 2 });
    await nextTick();
    expect(painted(view)).toEqual([]);
  });
});
