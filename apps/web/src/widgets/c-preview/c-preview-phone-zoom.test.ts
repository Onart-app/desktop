import { beforeEach, describe, expect, it, vi } from 'vitest';

import { stubView } from '../../testing/stub-view.ts';
import { B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { openPhone, pictureProp, pointer, setupPhone, START, trackOf } from './phone-dom.ts';

import type { Opened } from './phone-dom.ts';

setupPhone(stubView);

// a finger down starts the long press's real timer: on a fake clock only `until` moves it, so a loaded machine's stall between
// a down and the next move can never let it fire (a tap's own times are the pointer events' timestamps, set by the test)
beforeEach(() => {
  vi.useFakeTimers();
});

/** Mounts the preview on the second frame (1024 × 1536) in a 400 × 800 stage: fit is 39,0625%, centred 100 px down. */
const open = () => openPhone(fakePreviewStudio(), B, PREVIEW_IDS);

/** The fit scale of the frame in the test stage (400 / 1024). */
const FIT = 400 / 1024;

const number = (view: Opened, name: string): number =>
  Number.parseFloat(pictureProp(view, name) ?? 'NaN');

/** The counter, its no-break space as a plain one. */
const counter = (view: Opened): string =>
  view.wrapper.find('[data-testid="preview-count"]').text().replace(/\s/g, ' ');

/** The slides are hidden (the zoomed picture is on). */
const slidesHidden = (view: Opened): boolean =>
  (trackOf(view).element as HTMLElement).style.getPropertyValue('display') === 'none';

const tap = (view: Opened, t: number, at = START): void => {
  pointer(view.stage, 'pointerdown', at, { t });
  pointer(view.stage, 'pointerup', at, { t: t + 40 });
};

/** A double tap at `at`, `t` ms into the test. */
const doubleTap = async (view: Opened, t: number, at = START): Promise<void> => {
  tap(view, t, at);
  tap(view, t + 150, at);
  await view.wrapper.vm.$nextTick();
};

/** Puts two fingers down at `a` and `b`. */
const pinchStart = async (
  view: Opened,
  a: { x: number; y: number },
  b: { x: number; y: number },
): Promise<void> => {
  pointer(view.stage, 'pointerdown', a, { t: 0, id: 1 });
  pointer(view.stage, 'pointerdown', b, { t: 10, id: 2 });
  await view.wrapper.vm.$nextTick();
};

/** Moves the two fingers to `a` and `b`. */
const pinchTo = async (
  view: Opened,
  a: { x: number; y: number },
  b: { x: number; y: number },
  t = 100,
): Promise<void> => {
  pointer(view.stage, 'pointermove', a, { t, id: 1 });
  pointer(view.stage, 'pointermove', b, { t: t + 1, id: 2 });
  await view.wrapper.vm.$nextTick();
};

/** Lifts the two fingers where they are. */
const pinchEnd = async (
  view: Opened,
  a: { x: number; y: number },
  b: { x: number; y: number },
): Promise<void> => {
  pointer(view.stage, 'pointerup', a, { t: 200, id: 1 });
  pointer(view.stage, 'pointerup', b, { t: 201, id: 2 });
  await view.wrapper.vm.$nextTick();
};

describe('the double tap', () => {
  it('zooms in at the tapped point to 100%, turns the swipes off, and a second one goes back to fit', async () => {
    const view = await open();
    expect(number(view, '--zoom-s')).toBeCloseTo(FIT, 6);
    expect(slidesHidden(view)).toBe(false);

    await doubleTap(view, 0, { x: 300, y: 400 });
    expect(number(view, '--zoom-s')).toBeCloseTo(1, 6);
    // the image point under the finger stays under it: (300, 400) in the fitted picture at (0, 100)
    expect(number(view, '--zoom-x')).toBeCloseTo(300 - (300 / FIT) * 1, 4);
    expect(number(view, '--zoom-y')).toBeCloseTo(400 - ((400 - 100) / FIT) * 1, 4);
    expect(slidesHidden(view)).toBe(true);
    expect(counter(view)).toBe('100%');
    expect(view.wrapper.find('[data-testid="preview-zoom-image"]').attributes('src')).toBe(
      '/files/frm_000000000b',
    );
    expect(view.wrapper.find('[data-testid="preview-stand-in"]').attributes('src')).toBe(
      '/files/frm_000000000b?w=1600',
    );

    pointer(view.stage, 'pointerdown', START, { t: 900 });
    pointer(view.stage, 'pointermove', { x: START.x - 200, y: START.y }, { t: 1000 });
    pointer(view.stage, 'pointerup', { x: START.x - 200, y: START.y }, { t: 1010 });
    expect(view.wrapper.emitted('open')).toBeUndefined();

    await doubleTap(view, 2000);
    expect(number(view, '--zoom-s')).toBeCloseTo(FIT, 6);
    expect(slidesHidden(view)).toBe(false);
    expect(counter(view)).toBe('2 / 3');
  });

  it('is not a double tap when the taps are far apart in time or place', async () => {
    const view = await open();
    tap(view, 0);
    tap(view, 600);
    tap(view, 1000);
    tap(view, 1100, { x: 20, y: 20 });
    await view.wrapper.vm.$nextTick();
    expect(slidesHidden(view)).toBe(false);
    expect(number(view, '--zoom-s')).toBeCloseTo(FIT, 6);
  });

  it('is a double click for a mouse in a narrow window', async () => {
    const view = await open();
    view.stage.dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 400 }),
    );
    await view.wrapper.vm.$nextTick();
    expect(number(view, '--zoom-s')).toBeCloseTo(1, 6);
  });
});

describe('the pinch', () => {
  it("zooms with the fingers' spread around their midpoint and shows the live level", async () => {
    const view = await open();
    await pinchStart(view, { x: 300, y: 500 }, { x: 340, y: 500 });
    expect(slidesHidden(view)).toBe(true);
    await pinchTo(view, { x: 280, y: 500 }, { x: 360, y: 500 });
    // twice the spread: twice the scale, and the image point that was under (320, 500) is still under it
    expect(number(view, '--zoom-s')).toBeCloseTo(2 * FIT, 6);
    expect(number(view, '--zoom-x')).toBeCloseTo(320 - 320 * 2, 4);
    expect(number(view, '--zoom-y')).toBeCloseTo(500 - (500 - 100) * 2, 4);
    expect(counter(view)).toBe('78%');
    await pinchEnd(view, { x: 280, y: 500 }, { x: 360, y: 500 });
    expect(slidesHidden(view)).toBe(true);
    expect(view.wrapper.emitted('open')).toBeUndefined();
  });

  it('also drags the picture with the midpoint, and stops at the fit scale when pinching in', async () => {
    const view = await open();
    await pinchStart(view, { x: 200, y: 400 }, { x: 260, y: 400 });
    await pinchTo(view, { x: 150, y: 400 }, { x: 350, y: 400 });
    const zoomed = number(view, '--zoom-s');
    expect(zoomed).toBeCloseTo(FIT * (200 / 60), 6);
    // pinching in past fit goes no further than fit
    await pinchTo(view, { x: 220, y: 400 }, { x: 230, y: 400 }, 150);
    expect(number(view, '--zoom-s')).toBeCloseTo(FIT, 6);
  });

  it('lands on fit when it ends close to it, and brings the swipes back', async () => {
    const view = await open();
    await pinchStart(view, { x: 180, y: 400 }, { x: 280, y: 400 });
    await pinchTo(view, { x: 179, y: 400 }, { x: 281, y: 400 });
    expect(number(view, '--zoom-s')).toBeCloseTo(FIT * 1.02, 6);
    await pinchEnd(view, { x: 179, y: 400 }, { x: 281, y: 400 });
    expect(number(view, '--zoom-s')).toBeCloseTo(FIT, 6);
    expect(slidesHidden(view)).toBe(false);
    expect(counter(view)).toBe('2 / 3');
  });

  it('goes on panning with the finger that stays down, from where the picture is', async () => {
    const view = await open();
    await pinchStart(view, { x: 300, y: 500 }, { x: 340, y: 500 });
    await pinchTo(view, { x: 280, y: 500 }, { x: 360, y: 500 });
    const x = number(view, '--zoom-x');
    pointer(view.stage, 'pointerup', { x: 360, y: 500 }, { t: 200, id: 2 });
    pointer(view.stage, 'pointermove', { x: 290, y: 500 }, { t: 210, id: 1 });
    await view.wrapper.vm.$nextTick();
    expect(number(view, '--zoom-x')).toBeCloseTo(x + 10, 6);
    pointer(view.stage, 'pointerup', { x: 290, y: 500 }, { t: 220, id: 1 });
    await view.wrapper.vm.$nextTick();
    // lifting the pinch is neither a swipe nor a tap
    expect(view.wrapper.emitted('open')).toBeUndefined();
    expect(slidesHidden(view)).toBe(true);
  });
});

describe('one finger on a zoomed picture', () => {
  it("pans it past a few px, never on a tap's jitter, and does not step to a neighbour", async () => {
    const view = await open();
    await doubleTap(view, 0, { x: 300, y: 400 });
    const x = number(view, '--zoom-x');
    const y = number(view, '--zoom-y');

    pointer(view.stage, 'pointerdown', START, { t: 1000 });
    pointer(view.stage, 'pointermove', { x: START.x + 1, y: START.y + 2 }, { t: 1010 });
    await view.wrapper.vm.$nextTick();
    expect(number(view, '--zoom-x')).toBeCloseTo(x, 6);

    pointer(view.stage, 'pointermove', { x: START.x - 40, y: START.y - 30 }, { t: 1100 });
    pointer(view.stage, 'pointermove', { x: START.x - 60, y: START.y - 30 }, { t: 1150 });
    pointer(view.stage, 'pointerup', { x: START.x - 60, y: START.y - 30 }, { t: 1160 });
    await view.wrapper.vm.$nextTick();
    expect(number(view, '--zoom-x')).toBeCloseTo(x - 60, 6);
    expect(number(view, '--zoom-y')).toBeCloseTo(y - 30, 6);
    expect(view.wrapper.emitted('open')).toBeUndefined();
  });

  it('keeps the picture inside its edges', async () => {
    const view = await open();
    await doubleTap(view, 0, { x: 300, y: 400 });
    pointer(view.stage, 'pointerdown', START, { t: 1000 });
    pointer(view.stage, 'pointermove', { x: START.x + 700, y: START.y }, { t: 1100 });
    pointer(view.stage, 'pointerup', { x: START.x + 700, y: START.y }, { t: 1110 });
    await view.wrapper.vm.$nextTick();
    expect(number(view, '--zoom-x')).toBe(0);
  });
});
