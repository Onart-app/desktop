import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import COnartMark from './index.vue';
import { ONART_INTRO } from './onart-intro.ts';

/** A frame clock the test turns by hand: `tick(ms)` runs the callbacks asked for, at that time. */
function frameClock(): { tick: (ms: number) => void; pending: () => number } {
  let next = 1;
  const queue = new Map<number, FrameRequestCallback>();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
    queue.set(next, callback);
    return next++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number): void => {
    queue.delete(id);
  });
  return {
    tick: (ms) => {
      const callbacks = [...queue.values()];
      queue.clear();
      for (const callback of callbacks) {
        callback(ms);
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('c-onart-mark', () => {
  it('plays the intro once on the frame clock and emits done on its last frame', async () => {
    reducedMotion(false);
    const clock = frameClock();
    const wrapper = mount(COnartMark, { props: { intro: true } });
    clock.tick(5000);
    await wrapper.vm.$nextTick();
    clock.tick(5000 + 1300);
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('done')).toBeUndefined();
    clock.tick(5000 + ONART_INTRO.end);
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('done')).toHaveLength(1);
    // it is over: no further frame is asked for
    expect(clock.pending()).toBe(0);
  });

  it('stops asking for frames when it goes away', () => {
    reducedMotion(false);
    const clock = frameClock();
    const wrapper = mount(COnartMark, { props: { intro: true } });
    expect(clock.pending()).toBe(1);
    wrapper.unmount();
    expect(clock.pending()).toBe(0);
  });
});

describe('c-onart-mark, the agent’s mark', () => {
  function withAnimate(): { animate: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn> } {
    const cancel = vi.fn();
    const animate = vi.fn(() => ({ cancel, finished: Promise.resolve() }));
    Object.defineProperty(SVGElement.prototype, 'animate', { value: animate, configurable: true });
    return { animate, cancel };
  }

  afterEach(() => {
    Reflect.deleteProperty(SVGElement.prototype, 'animate');
  });

  it('shows nothing at load and starts its timeline from 1 at each new value, replacing the one before', async () => {
    reducedMotion(false);
    const { animate, cancel } = withAnimate();
    const wrapper = mount(COnartMark, { props: { agentPulse: 4 } });
    expect(animate).not.toHaveBeenCalled();
    await wrapper.setProps({ agentPulse: 5 });
    expect(animate).toHaveBeenCalledTimes(1);
    await wrapper.setProps({ agentPulse: 6 });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenCalledTimes(2);
  });

  it('starts at 0.7 under reduced motion', async () => {
    reducedMotion(true);
    const { animate } = withAnimate();
    const wrapper = mount(COnartMark, { props: { variant: 'o' } });
    await wrapper.setProps({ agentPulse: 1 });
    const frames = animate.mock.calls[0] as unknown as [{ opacity: number }[]];
    expect(frames[0][0]?.opacity).toBe(0.7);
  });
});
