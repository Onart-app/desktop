import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import CRefCircles from './index.vue';

import type { RefCircleItem } from './ref-circles.ts';

const item = (key: string, extra: Partial<RefCircleItem> = {}): RefCircleItem => ({
  key,
  src: `/files/${key}`,
  hint: `Зобр. ${key}
Зробити базою`,
  ...extra,
});

describe('c-ref-circles dragging across the stacks', () => {
  const rowItems: RefCircleItem[] = [
    item('a', { base: true }),
    item('m', { mask: true }),
    item('b'),
    item('c'),
  ];
  // happy-dom has no layout: the base stack at 0 and 40, a gap, the references at 112 and 152, circles 60 wide
  const LEFTS = [0, 40, 112, 152];

  function mountStacks() {
    const wrapper = mount(CRefCircles, {
      props: { items: rowItems, removable: true, reorderable: true, aimable: true },
      attachTo: document.body,
    });
    for (const [index, circle] of wrapper.findAll('[data-testid="ref-circle"]').entries()) {
      Object.defineProperty(circle.element, 'offsetLeft', { value: LEFTS[index] });
      Object.defineProperty(circle.element, 'offsetWidth', { value: 60 });
    }
    return wrapper;
  }
  const drag = async (
    wrapper: ReturnType<typeof mountStacks>,
    index: number,
    dx: number,
  ): Promise<void> => {
    const circle = wrapper.findAll('[data-testid="ref-circle"]')[index];
    circle?.element.dispatchEvent(
      new PointerEvent('pointerdown', { clientX: 100, pointerId: 1, button: 0, bubbles: true }),
    );
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 100 + dx, pointerId: 1 }));
    await wrapper.vm.$nextTick();
  };
  const release = (): void => {
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
  };

  afterEach(async () => {
    release();
    document.body.replaceChildren();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it('outlines a reference whose centre crossed the references’ left edge, moves nothing else, and drops it on the base', async () => {
    const wrapper = mountStacks();
    // c: 152 → 32, its centre 62 is left of the references’ edge (112)
    await drag(wrapper, 3, -120);
    expect(
      wrapper
        .findAll<HTMLElement>('[data-testid="ref-circle"]')
        .map((one) => one.element.style.getPropertyValue('--c-ref-circles-shift')),
    ).toEqual(['0px', '0px', '0px', '-120px']);
    release();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('move')).toEqual([['c', { stack: 'base' }]]);
    expect(wrapper.find('.c-ref-circles__item_aimed').exists()).toBe(false);
  });

  it('drops the base among the references at the place its centre is over', async () => {
    const wrapper = mountStacks();
    // a: 0 → 150, its centre 180 is past b’s (142) and short of c’s (182)
    await drag(wrapper, 0, 150);
    release();
    expect(wrapper.emitted('move')).toEqual([['a', { stack: 'refs', at: 1 }]]);
  });

  it('slides the references from the place the base is over one place right, as a reorder does', async () => {
    const wrapper = mountStacks();
    const shifts = () =>
      wrapper
        .findAll<HTMLElement>('[data-testid="ref-circle"]')
        .map((one) => one.element.style.getPropertyValue('--c-ref-circles-shift'));
    // a: 0 → 100, its centre 130 is over b (112..172): b and c make room
    await drag(wrapper, 0, 100);
    expect(shifts()).toEqual(['100px', '0px', '40px', '40px']);
    release();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('move')).toEqual([['a', { stack: 'refs', at: 0 }]]);
    // still short of the stack: nothing slides
    await drag(wrapper, 0, 50);
    expect(shifts()).toEqual(['50px', '0px', '0px', '0px']);
  });

  it('puts an aimed drag back on Esc: nothing is reported and the outline goes', async () => {
    const wrapper = mountStacks();
    await drag(wrapper, 3, -120);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
    release();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('move')).toBeUndefined();
    expect(wrapper.find('.c-ref-circles__item_aimed').exists()).toBe(false);
  });
});
