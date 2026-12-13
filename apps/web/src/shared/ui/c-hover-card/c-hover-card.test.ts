import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { until } from '../../../testing/until.ts';
import CHoverCard from './index.vue';

enableAutoUnmount(afterEach);
afterEach(() => {
  document.body.replaceChildren();
});

/** A card pinned open by a click on its target, holding a scroller. */
async function openCard() {
  const target = document.createElement('button');
  document.body.append(target);
  const wrapper = mount(CHoverCard, {
    attachTo: document.body,
    props: { target, label: 'RAM' },
    slots: { default: '<div data-hover-scroll data-testid="scroller">rows</div>' },
  });
  target.click();
  await until(() => {
    expect(document.body.querySelector('[data-hover-card]')).not.toBeNull();
  });
  const scroller = document.body.querySelector<HTMLElement>('[data-hover-scroll]');
  if (scroller === null) {
    throw new Error('no scroller');
  }
  return { wrapper, scroller };
}

const wheel = (scroller: HTMLElement, init: WheelEventInit): WheelEvent => {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
  // happy-dom's wheel event drops the modifier of its init
  Object.defineProperty(event, 'shiftKey', { value: init.shiftKey === true });
  scroller.dispatchEvent(event);
  return event;
};

describe('c-hover-card', () => {
  it('turns a Shift wheel into a vertical scroll of its table, and leaves a plain wheel to the browser', async () => {
    const { scroller } = await openCard();
    const plain = wheel(scroller, { deltaY: 120 });
    expect(plain.defaultPrevented).toBe(false);
    expect(scroller.scrollTop).toBe(0);
    // the browser reports a Shift wheel as a sideways one in some engines: either delta scrolls down
    const sideways = wheel(scroller, { deltaX: 80, shiftKey: true });
    expect(sideways.defaultPrevented).toBe(true);
    expect(scroller.scrollTop).toBe(80);
    const down = wheel(scroller, { deltaY: 40, shiftKey: true });
    expect(down.defaultPrevented).toBe(true);
    expect(scroller.scrollTop).toBe(120);
  });

  it('closes on Esc before the layer under it hears the key', async () => {
    await openCard();
    const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    window.dispatchEvent(key);
    await until(() => {
      expect(document.body.querySelector('[data-hover-card]')).toBeNull();
    });
    expect(key.defaultPrevented).toBe(true);
  });
});
