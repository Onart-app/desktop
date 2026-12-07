import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LONG_PRESS_MS } from '../../lib/index.ts';
import CTooltip from '../c-tooltip/index.vue';
import CRefCircles from './index.vue';
import { placeCircles } from './ref-circles.ts';

import type { RefCircleItem } from './ref-circles.ts';

const item = (key: string, extra: Partial<RefCircleItem> = {}): RefCircleItem => ({
  key,
  src: `/files/${key}`,
  hint: `Зобр. ${key}\nЗробити базою`,
  ...extra,
});

describe('placeCircles', () => {
  it('keeps the given order where there is no base', () => {
    expect(placeCircles([item('a'), item('b')]).map((circle) => circle.key)).toEqual(['a', 'b']);
  });
});

describe('c-ref-circles', () => {
  const rows = [item('a', { base: true }), item('b'), item('c', { plain: true, src: undefined })];

  it('asks for the circle’s menu on a right click and, once, on a finger’s long press', () => {
    vi.useFakeTimers();
    try {
      const wrapper = mount(CRefCircles, { props: { items: rows } });
      const circle = wrapper.findAll('[data-testid="ref-circle"]')[1];
      circle?.element.dispatchEvent(
        new MouseEvent('contextmenu', {
          clientX: 12,
          clientY: 34,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(wrapper.emitted('menu')).toEqual([['b', { x: 12, y: 34 }]]);

      circle?.element.dispatchEvent(
        new PointerEvent('pointerdown', {
          clientX: 5,
          clientY: 6,
          pointerType: 'touch',
          bubbles: true,
        }),
      );
      vi.advanceTimersByTime(LONG_PRESS_MS + 1);
      // the browser's own contextmenu after the same long press must not ask twice
      circle?.element.dispatchEvent(
        new MouseEvent('contextmenu', { clientX: 5, clientY: 6, bubbles: true, cancelable: true }),
      );
      expect(wrapper.emitted('menu')).toEqual([
        ['b', { x: 12, y: 34 }],
        ['b', { x: 5, y: 6 }],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('picks on a press of the circle, removes (and does not pick) on the badge or Delete', async () => {
    const wrapper = mount(CRefCircles, { props: { items: rows, removable: true } });
    const second = wrapper.findAll('[data-testid="ref-circle"]')[1];
    const circle = second?.find('.c-ref-circles__circle');
    const remove = second?.find('[data-testid="ref-circle-remove"]');
    // the badge is its own small target beside the circle's button, never wrapping it: a press elsewhere on the circle picks
    expect(circle?.element.contains(remove?.element ?? null)).toBe(false);
    expect(remove?.element.contains(circle?.element ?? null)).toBe(false);
    await circle?.trigger('click');
    expect(wrapper.emitted('pick')).toEqual([['b', expect.any(MouseEvent)]]);
    expect(wrapper.emitted('remove')).toBeUndefined();
    await remove?.trigger('click');
    expect(wrapper.emitted('remove')).toEqual([['b']]);
    expect(wrapper.emitted('pick')).toHaveLength(1);
    await circle?.trigger('keydown', { key: 'Delete', code: 'Delete' });
    expect(wrapper.emitted('remove')).toHaveLength(2);
  });

  it('keeps the Delete press to itself: prevented, never bubbling to the gallery, and focus stays in the row', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const wrapper = mount(CRefCircles, { props: { items: rows, removable: true }, attachTo: host });
    const heard: KeyboardEvent[] = [];
    const listen = (event: KeyboardEvent): number => heard.push(event);
    window.addEventListener('keydown', listen);
    const circle = wrapper.findAll('.c-ref-circles__circle')[1];
    const press = new KeyboardEvent('keydown', {
      key: 'Delete',
      code: 'Delete',
      bubbles: true,
      cancelable: true,
    });
    circle?.element.dispatchEvent(press);
    await wrapper.vm.$nextTick();
    window.removeEventListener('keydown', listen);
    expect(press.defaultPrevented).toBe(true);
    expect(heard).toEqual([]);
    expect(wrapper.emitted('remove')).toEqual([['b']]);
    expect(host.contains(document.activeElement)).toBe(true);
    wrapper.unmount();
    host.remove();
  });
});

describe('c-ref-circles dragging', () => {
  const four = ['a', 'b', 'c', 'd'].map((key) => item(key));

  // happy-dom has no layout: the places are given, 40 px apart
  function mountRow(props: Record<string, unknown> = {}) {
    const wrapper = mount(CRefCircles, {
      props: { items: four, removable: true, reorderable: true, ...props },
      attachTo: document.body,
    });
    for (const [index, circle] of wrapper.findAll('[data-testid="ref-circle"]').entries()) {
      Object.defineProperty(circle.element, 'offsetLeft', { value: index * 40 });
    }
    return wrapper;
  }
  const move = (x: number): void => {
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, pointerId: 1 }));
  };
  const up = (): void => {
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
  };
  const down = (wrapper: ReturnType<typeof mountRow>, index: number, x = 100): void => {
    const circle = wrapper.findAll('[data-testid="ref-circle"]')[index];
    circle?.element.dispatchEvent(
      new PointerEvent('pointerdown', { clientX: x, pointerId: 1, button: 0, bubbles: true }),
    );
  };

  // the click a drag eats is waited for by a zero timer: let it lapse before the next test presses
  afterEach(async () => {
    document.body.replaceChildren();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  it('reports where a circle landed once (its key and its place in the stack), and the circles in between slide to make room while it is held', async () => {
    const wrapper = mountRow();
    down(wrapper, 0);
    move(190);
    await wrapper.vm.$nextTick();
    const shifts = wrapper
      .findAll<HTMLElement>('[data-testid="ref-circle"]')
      .map((one) => one.element.style.getPropertyValue('--c-ref-circles-shift'));
    // 90 px right: over place 2, so b and c step left into the room it leaves
    expect(shifts).toEqual(['90px', '-40px', '-40px', '0px']);
    expect(wrapper.emitted('move')).toBeUndefined();
    up();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('move')).toEqual([['a', { stack: 'refs', at: 2 }]]);
    expect(
      wrapper
        .findAll<HTMLElement>('[data-testid="ref-circle"]')
        .map((one) => one.element.style.getPropertyValue('--c-ref-circles-shift')),
    ).toEqual(['0px', '0px', '0px', '0px']);
  });

  it('is clamped to the row: a drag far past the end lands on the last place', () => {
    const wrapper = mountRow();
    down(wrapper, 3);
    move(-900);
    up();
    expect(wrapper.emitted('move')).toEqual([['d', { stack: 'refs', at: 0 }]]);
  });

  it('keeps a press without movement a press, and swallows the click that ends a drag', async () => {
    const wrapper = mountRow();
    const circle = (index: number) => wrapper.findAll('.c-ref-circles__circle')[index];
    down(wrapper, 1);
    move(102);
    up();
    await circle(1)?.trigger('click', { detail: 1 });
    expect(wrapper.emitted('pick')).toEqual([['b', expect.any(MouseEvent)]]);
    expect(wrapper.emitted('move')).toBeUndefined();

    down(wrapper, 1);
    move(160);
    up();
    await circle(1)?.trigger('click', { detail: 1 });
    expect(wrapper.emitted('pick')).toHaveLength(1);
    expect(wrapper.emitted('move')).toEqual([['b', { stack: 'refs', at: 2 }]]);
  });

  it('puts everything back on Esc and drags nothing when it is not reorderable', () => {
    const wrapper = mountRow();
    down(wrapper, 0);
    move(190);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
    up();
    expect(wrapper.emitted('move')).toBeUndefined();

    const still = mountRow({ reorderable: false });
    down(still, 0);
    move(190);
    up();
    expect(still.emitted('move')).toBeUndefined();
  });

  it('keeps the remove badge out of the Tab order, and hides it and the tooltip while the circle is held', async () => {
    const wrapper = mountRow();
    const circles = () => wrapper.findAll('[data-testid="ref-circle"]');
    const badge = (index: number) => circles()[index]?.find('[data-testid="ref-circle-remove"]');
    expect(badge(0)?.attributes('tabindex')).toBe('-1');
    // the circles' own tooltips: the badges' say what a press removes
    const speaks = () =>
      wrapper
        .findAllComponents(CTooltip)
        .filter((one) => !String(one.props('text')).includes('Прибрати'))
        .map((one) => one.props('text') !== '');
    expect(speaks()).toEqual([true, true, true, true]);
    down(wrapper, 0);
    move(190);
    await wrapper.vm.$nextTick();
    expect(badge(0)?.exists()).toBe(false);
    expect(badge(1)?.exists()).toBe(true);
    expect(speaks()).toEqual([false, false, false, false]);
    up();
    await wrapper.vm.$nextTick();
    expect(badge(0)?.exists()).toBe(true);
    expect(speaks()).toEqual([true, true, true, true]);
  });

  it('draws no badge on a screen with no hover: a tap opens the circle, a long press its menu; Delete still removes', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(hover: none)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    try {
      const wrapper = mountRow();
      expect(wrapper.find('[data-testid="ref-circle-remove"]').exists()).toBe(false);
      await wrapper
        .findAll('.c-ref-circles__circle')[1]
        ?.trigger('keydown', { key: 'Delete', code: 'Delete' });
      expect(wrapper.emitted('remove')).toEqual([['b']]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
