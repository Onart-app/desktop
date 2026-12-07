import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { START_SPLASH_FADE_MS, START_SPLASH_KEY, START_SPLASH_MAX_MS } from '../start-splash.ts';
import CStartSplash from './index.vue';

const END = 2380;

// a splash left mounted by one test would keep swallowing the keys of the next
enableAutoUnmount(afterEach);

/** A frame clock turned by hand: the intro inside the splash plays on it. */
function frameClock(): (ms: number) => void {
  let next = 1;
  const queue = new Map<number, FrameRequestCallback>();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
    queue.set(next, callback);
    return next++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number): void => {
    queue.delete(id);
  });
  return (ms) => {
    const callbacks = [...queue.values()];
    queue.clear();
    for (const callback of callbacks) {
      callback(ms);
    }
  };
}

/** Plays the intro to its end: the first frame sets the origin, the second is past the end. */
async function playIntro(tick: (ms: number) => void): Promise<void> {
  tick(1000);
  tick(1000 + END);
  await nextTick();
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('c-start-splash', () => {
  it('is done once the intro has played, the app is ready and the fade has ended', async () => {
    const tick = frameClock();
    const ready = deferred();
    const wrapper = mount(CStartSplash, { props: { ready: ready.promise } });

    await playIntro(tick);
    await vi.advanceTimersByTimeAsync(1000);
    expect(wrapper.emitted('done')).toBeUndefined();

    ready.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(wrapper.emitted('done')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(START_SPLASH_FADE_MS - 1);
    expect(wrapper.emitted('done')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(wrapper.emitted('done')).toHaveLength(1);
  });

  it('leaves on its own when the app never says it is ready', async () => {
    frameClock();
    const wrapper = mount(CStartSplash, { props: { ready: new Promise<void>(() => undefined) } });
    await vi.advanceTimersByTimeAsync(START_SPLASH_MAX_MS);
    await vi.advanceTimersByTimeAsync(START_SPLASH_FADE_MS);
    expect(wrapper.emitted('done')).toHaveLength(1);
  });

  it('counts a promise that rejects as ready, and under reduced motion needs only the app', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    frameClock();
    const wrapper = mount(CStartSplash, { props: { ready: Promise.reject(new Error('down')) } });
    await vi.advanceTimersByTimeAsync(START_SPLASH_FADE_MS);
    expect(wrapper.emitted('done')).toHaveLength(1);
  });

  it('keeps window-level keys from the app while it shows, and lets them through once it is gone', () => {
    frameClock();
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    const wrapper = mount(CStartSplash, { props: { ready: new Promise<void>(() => undefined) } });
    const press = (): void => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', ctrlKey: true, bubbles: true }),
      );
    };
    press();
    expect(seen).not.toHaveBeenCalled();
    wrapper.unmount();
    press();
    expect(seen).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', seen);
  });

  it('stops its timers when it is removed', async () => {
    frameClock();
    const wrapper = mount(CStartSplash, { props: { ready: new Promise<void>(() => undefined) } });
    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(START_SPLASH_MAX_MS + START_SPLASH_FADE_MS);
    expect(wrapper.emitted('done')).toBeUndefined();
  });

  describe('after the shell’s start page (still)', () => {
    afterEach(() => {
      window.sessionStorage.removeItem(START_SPLASH_KEY);
      window.history.replaceState(null, '', '/');
    });

    it('needs only the app to be ready, with no intro to wait for', async () => {
      frameClock();
      const ready = deferred();
      const wrapper = mount(CStartSplash, { props: { ready: ready.promise, still: true } });
      await vi.advanceTimersByTimeAsync(1000);
      expect(wrapper.emitted('done')).toBeUndefined();

      ready.resolve();
      await vi.advanceTimersByTimeAsync(START_SPLASH_FADE_MS - 1);
      expect(wrapper.emitted('done')).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(wrapper.emitted('done')).toHaveLength(1);
    });

    it('sets the session flag and takes intro=played out of the address, before the hash, when it leaves', async () => {
      frameClock();
      window.history.replaceState(null, '', '/app/?intro=played#/p/x');
      mount(CStartSplash, { props: { ready: Promise.resolve(), still: true } });
      expect(window.location.search).toBe('?intro=played');
      expect(window.sessionStorage.getItem(START_SPLASH_KEY)).toBeNull();
      await vi.advanceTimersByTimeAsync(0);
      expect(window.sessionStorage.getItem(START_SPLASH_KEY)).toBe('1');
      expect(window.location.search).toBe('');
      expect(window.location.hash).toBe('#/p/x');
    });

    it('still leaves after 10 s when the app never says it is ready, and swallows keys meanwhile', async () => {
      frameClock();
      const seen = vi.fn();
      window.addEventListener('keydown', seen);
      const wrapper = mount(CStartSplash, {
        props: { ready: new Promise<void>(() => undefined), still: true },
      });
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }),
      );
      expect(seen).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(START_SPLASH_MAX_MS + START_SPLASH_FADE_MS);
      expect(wrapper.emitted('done')).toHaveLength(1);
      window.removeEventListener('keydown', seen);
    });

    it('does not touch the flag or the address on the intro’s own first-load path', async () => {
      const tick = frameClock();
      window.history.replaceState(null, '', '/app/?intro=played');
      mount(CStartSplash, { props: { ready: Promise.resolve() } });
      await vi.advanceTimersByTimeAsync(0);
      await playIntro(tick);
      expect(window.sessionStorage.getItem(START_SPLASH_KEY)).toBeNull();
      expect(window.location.search).toBe('?intro=played');
    });
  });
});
