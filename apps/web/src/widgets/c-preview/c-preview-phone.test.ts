import { describe, expect, it, vi } from 'vitest';

import { LONG_PRESS_MS } from '../../shared/lib/index.ts';
import { stubView } from '../../testing/stub-view.ts';
import { A, B, C, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import {
  hold,
  openPhone,
  pointer,
  prop,
  px,
  rootOf,
  setupPhone,
  START,
  swipe,
  trackOf,
  WIDTH,
} from './phone-dom.ts';
import { button } from './test-dom.ts';

import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

setupPhone(stubView);

/** Mounts the preview on `frameId` over a fake studio at phone width. */
const open = (frameId: FrameId, options?: Parameters<typeof fakePreviewStudio>[0]) =>
  openPhone(fakePreviewStudio(options), frameId, PREVIEW_IDS);

describe('the strip and the bar', () => {
  it('hands «Згенерувати ще раз» from the bar to the parameters panel', async () => {
    const { wrapper, intents } = await open(A);
    await button(wrapper, 'Згенерувати ще раз').trigger('click');
    expect(intents).toEqual([{ kind: 'variants', ids: [A] }]);
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('trashes from the bar with the undo toast and moves to the next frame', async () => {
    const { wrapper, calls } = await open(B);
    await button(wrapper, 'У кошик').trigger('click');
    await until(() => {
      expect(calls.trash).toHaveBeenCalledWith({ ids: [B] });
    });
    expect(wrapper.emitted('open')).toEqual([[C]]);
  });
});

describe('swipes', () => {
  it('goes to the next frame on a swipe left and to the previous on a swipe right', async () => {
    const view = await open(B);
    await swipe(view, -150, 6);
    await until(() => {
      expect(view.wrapper.emitted('open')).toEqual([[C]]);
    });
    expect(prop(trackOf(view).element, '--swipe-x')).toBe(`${String(-WIDTH)}px`);

    const back = await open(B);
    await swipe(back, 150, -6);
    await until(() => {
      expect(back.wrapper.emitted('open')).toEqual([[A]]);
    });
  });

  it('does nothing past the last frame and past the first, and stretches like a rubber band', async () => {
    const first = await open(A);
    await hold(first, 100, 0);
    const shown = px(prop(trackOf(first).element, '--swipe-x'));
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(100);
    pointer(first.stage, 'pointerup', { x: START.x + 300, y: START.y }, { t: 100 });
    await first.wrapper.vm.$nextTick();
    await swipe(first, 300, 0, 100);
    expect(first.wrapper.emitted('open')).toBeUndefined();
    expect(prop(trackOf(first).element, '--swipe-x')).toBe('0px');

    const last = await open(C);
    await swipe(last, -300, 0, 100);
    expect(last.wrapper.emitted('open')).toBeUndefined();
    expect(prop(trackOf(last).element, '--swipe-x')).toBe('0px');
  });

  it('closes on a drag down of a fifth of the height, fading the chrome on the way', async () => {
    const view = await open(B);
    await hold(view, 0, 100);
    expect(prop(trackOf(view).element, '--swipe-y')).toBe('100px');
    expect(px(prop(rootOf(view).element, '--chrome-fade'))).toBeGreaterThan(0);
    pointer(view.stage, 'pointerup', { x: START.x, y: START.y + 100 }, { t: 2000 });
    await view.wrapper.vm.$nextTick();
    expect(view.wrapper.emitted('close')).toBeUndefined();

    const far = await open(B);
    await swipe(far, 0, 170, 900);
    await until(() => {
      expect(far.wrapper.emitted('close')).toHaveLength(1);
    });
  });

  it('opens the info sheet on a drag up of a quarter of its height, the sheet following the finger', async () => {
    const view = await open(B);
    await hold(view, 0, -60);
    expect(prop(rootOf(view).element, '--sheet-shift')).toBe('-60px');
    expect(prop(trackOf(view).element, '--swipe-y')).toBe('0px');
    pointer(view.stage, 'pointerup', { x: START.x, y: START.y - 60 }, { t: 2000 });
    await view.wrapper.vm.$nextTick();
    expect(view.wrapper.emitted('info')).toBeUndefined();

    const far = await open(B);
    await swipe(far, 0, -120, 900);
    await until(() => {
      expect(far.wrapper.emitted('info')).toEqual([[true]]);
    });
  });

  it('springs back when a second finger lands or the browser cancels the gesture', async () => {
    const second = await open(B);
    pointer(second.stage, 'pointerdown', START, { t: 0 });
    pointer(second.stage, 'pointermove', { x: START.x - 60, y: START.y }, { t: 100 });
    pointer(second.stage, 'pointerdown', { x: 100, y: 100 }, { t: 110, id: 2 });
    await second.wrapper.vm.$nextTick();
    pointer(second.stage, 'pointermove', { x: START.x - 250, y: START.y }, { t: 150 });
    pointer(second.stage, 'pointerup', { x: START.x - 250, y: START.y }, { t: 160 });
    await second.wrapper.vm.$nextTick();
    expect(second.wrapper.emitted('open')).toBeUndefined();

    const cancelled = await open(B);
    await hold(cancelled, -80, 0);
    pointer(cancelled.stage, 'pointercancel', { x: START.x - 80, y: START.y }, { t: 450 });
    await cancelled.wrapper.vm.$nextTick();
    expect(prop(trackOf(cancelled).element, '--swipe-x')).toBe('0px');
    expect(cancelled.wrapper.emitted('open')).toBeUndefined();
  });

  it('keeps the viewer open on a tap with no move, however often it is repeated', async () => {
    const view = await open(B);
    for (const t of [0, 5000]) {
      pointer(view.stage, 'pointerdown', START, { t });
      pointer(view.stage, 'pointerup', START, { t: t + 40 });
    }
    await view.wrapper.vm.$nextTick();
    expect(view.wrapper.emitted('close')).toBeUndefined();
    expect(view.wrapper.emitted('open')).toBeUndefined();
  });

  it('is for fingers and pens: a mouse drag does nothing', async () => {
    const view = await open(B);
    pointer(view.stage, 'pointerdown', START, { t: 0, kind: 'mouse' });
    pointer(view.stage, 'pointermove', { x: START.x - 200, y: START.y }, { t: 100, kind: 'mouse' });
    pointer(view.stage, 'pointerup', { x: START.x - 200, y: START.y }, { t: 110, kind: 'mouse' });
    await view.wrapper.vm.$nextTick();
    expect(view.wrapper.emitted('open')).toBeUndefined();
    expect(prop(trackOf(view).element, '--swipe-x')).toBe('0px');
  });

  it('returns the track to the middle at once when the new frame arrives', async () => {
    const view = await open(B);
    await swipe(view, -150, 0);
    await until(() => {
      expect(view.wrapper.emitted('open')).toEqual([[C]]);
    });
    await view.wrapper.setProps({ frameId: C });
    expect(prop(trackOf(view).element, '--swipe-x')).toBe('0px');
  });
});

describe('the long press', () => {
  it('does not fire when the finger starts a swipe', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const view = await open(A);
    pointer(view.stage, 'pointerdown', START, { t: 0 });
    pointer(view.stage, 'pointermove', { x: START.x - 30, y: START.y }, { t: 100 });
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    expect(document.querySelectorAll('.c-menu__label')).toHaveLength(0);
  });
});
