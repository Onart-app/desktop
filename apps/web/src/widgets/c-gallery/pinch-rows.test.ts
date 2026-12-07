import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, h, ref } from 'vue';

import { PINCH_STEP_RATIO, pinchStep, usePinchRows } from './pinch-rows.ts';

afterEach(() => {
  document.body.replaceChildren();
});

describe('pinchStep', () => {
  it('steps taller rows when the fingers spread by the ratio, smaller when they close by it, else nothing', () => {
    expect(pinchStep(100, 100 * PINCH_STEP_RATIO)).toBe(1);
    expect(pinchStep(100, 100 * PINCH_STEP_RATIO - 1)).toBe(0);
    expect(pinchStep(100, 100 / PINCH_STEP_RATIO)).toBe(-1);
    expect(pinchStep(100, 100 / PINCH_STEP_RATIO + 1)).toBe(0);
    expect(pinchStep(0, 100)).toBe(0);
  });
});

describe('usePinchRows', () => {
  /** A touch event with these fingers on the screen (happy-dom has no `Touch`). */
  const touch = (el: Element, type: string, ...xs: number[]): void => {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, {
      touches: xs.map((x, i) => ({ identifier: i + 1, clientX: x, clientY: 0 })),
    });
    el.dispatchEvent(event);
  };

  it('steps once per spread or close of two fingers and takes the distance again after a step', () => {
    const steps: number[] = [];
    const Host = defineComponent({
      setup() {
        const el = ref<HTMLElement | null>(null);
        usePinchRows(el, (direction) => steps.push(direction));
        return () => h('div', { ref: el });
      },
    });
    const wrapper = mount(Host, { attachTo: document.body });
    const el = wrapper.element as HTMLElement;

    // the first finger moves before the second lands (the browser starts a pan): the pinch still counts
    touch(el, 'touchstart', 0);
    touch(el, 'touchmove', 10);
    touch(el, 'touchstart', 10, 110);
    touch(el, 'touchmove', 10, 130);
    expect(steps).toEqual([]);
    touch(el, 'touchmove', 10, 150);
    expect(steps).toEqual([1]);
    // the distance (140) is the new start: the same spread is not a second step
    touch(el, 'touchmove', 10, 160);
    expect(steps).toEqual([1]);
    touch(el, 'touchmove', 10, 110);
    expect(steps).toEqual([1, -1]);
    // one finger alone steps nothing, and a lifted finger ends the pinch
    touch(el, 'touchend', 10);
    touch(el, 'touchmove', 400);
    expect(steps).toEqual([1, -1]);
    wrapper.unmount();
  });
});
