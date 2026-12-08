import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { POSTCARD_HOLD, POSTCARD_MOVE } from '../../../../shared/lib/index.ts';
import CFirstRunWall from './index.vue';

import type { WallLoader } from './wall-pictures.ts';

/** A frame clock the test turns by hand: `play(ms)` runs the callbacks asked for, a step at a time, as if `ms` went by. */
function frameClock(): { play: (ms: number) => void; pending: () => number } {
  let next = 1;
  let stamp = 0;
  const queue = new Map<number, FrameRequestCallback>();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
    queue.set(next, callback);
    return next++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number): void => {
    queue.delete(id);
  });
  const step = (ms: number): void => {
    stamp += ms;
    const callbacks = [...queue.values()];
    queue.clear();
    for (const callback of callbacks) {
      callback(stamp);
    }
  };
  return {
    play: (ms) => {
      step(0);
      for (let left = ms; left > 0; left -= 100) {
        step(Math.min(100, left));
      }
    },
    pending: () => queue.size,
  };
}

function reducedMotion(on: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: on && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

/** happy-dom lays nothing out: the page is the window's left page, 432 by 604. */
function pageBox(): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 432,
    bottom: 604,
    width: 432,
    height: 604,
    toJSON: () => ({}),
  });
}

function windowHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** A loader whose wallpapers are made when the test says; it records which were asked for. */
function loader(): { load: WallLoader; asked: number[]; finish: () => void } {
  const asked: number[] = [];
  const waiting: (() => void)[] = [];
  const load: WallLoader = (index) =>
    new Promise((resolve) => {
      asked.push(index);
      waiting.push(() => {
        resolve({
          sharp: `sharp-${String(index)}`,
          soft: `soft-${String(index)}`,
          release: vi.fn(),
        });
      });
    });
  return {
    load,
    asked,
    finish: () => {
      waiting.splice(0).forEach((done) => {
        done();
      });
    },
  };
}

afterEach(() => {
  windowHidden(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the first-run window’s left page', () => {
  it('shows the loading look until a wallpaper is ready, then the first one standing, the next already asked for', async () => {
    reducedMotion(false);
    frameClock();
    pageBox();
    const made = loader();
    const wrapper = mount(CFirstRunWall, { props: { load: made.load }, attachTo: document.body });
    await flushPromises();
    expect(wrapper.attributes('data-loading')).toBe('true');
    expect(made.asked).toEqual([0, 1]);
    made.finish();
    await flushPromises();
    expect(wrapper.attributes('data-loading')).toBe('false');
    expect(wrapper.attributes('data-picture')).toBe('0');
    expect(wrapper.attributes('data-moving')).toBe('false');
    wrapper.unmount();
  });

  it('plays: a wallpaper stands six seconds and the next grows in', async () => {
    reducedMotion(false);
    const clock = frameClock();
    pageBox();
    const made = loader();
    const wrapper = mount(CFirstRunWall, { props: { load: made.load }, attachTo: document.body });
    await flushPromises();
    made.finish();
    await flushPromises();
    clock.play(POSTCARD_HOLD - 500);
    await wrapper.vm.$nextTick();
    expect(wrapper.attributes('data-moving')).toBe('false');
    clock.play(500 + POSTCARD_MOVE / 2);
    await wrapper.vm.$nextTick();
    expect(wrapper.attributes('data-moving')).toBe('true');
    clock.play(POSTCARD_MOVE);
    await wrapper.vm.$nextTick();
    expect(wrapper.attributes('data-picture')).toBe('1');
    wrapper.unmount();
  });

  it('stands still on the first wallpaper under reduced motion', async () => {
    reducedMotion(true);
    const clock = frameClock();
    pageBox();
    const made = loader();
    const wrapper = mount(CFirstRunWall, { props: { load: made.load }, attachTo: document.body });
    await flushPromises();
    expect(clock.pending()).toBe(0);
    expect(wrapper.attributes('data-still')).toBe('true');
    expect(made.asked).toEqual([0]);
    wrapper.unmount();
  });

  it('stops while the window is hidden and goes on when it is shown, and stops for good when it closes', async () => {
    reducedMotion(false);
    const clock = frameClock();
    pageBox();
    const made = loader();
    const wrapper = mount(CFirstRunWall, { props: { load: made.load }, attachTo: document.body });
    await flushPromises();
    expect(clock.pending()).toBe(1);
    windowHidden(true);
    expect(clock.pending()).toBe(0);
    windowHidden(false);
    expect(clock.pending()).toBe(1);
    wrapper.unmount();
    expect(clock.pending()).toBe(0);
  });
});
