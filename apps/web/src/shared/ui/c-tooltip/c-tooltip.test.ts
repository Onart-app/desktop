import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { focusBack, LONG_PRESS_MS } from '../../lib/index.ts';
import CMenu from '../c-menu/index.vue';
import { menuRows } from '../c-menu/menu-harness.ts';
import { resetTooltipState, TOUCH_HINT_MS } from './hover-state.ts';
import CTooltip from './index.vue';
import { typedKeys } from '../../../testing/typed-keys.ts';

import type { Keycaps } from '../../lib/index.ts';

beforeEach(() => {
  vi.useFakeTimers();
  // the fake clock starts at 0, which would read as «a tooltip just closed»
  vi.advanceTimersByTime(1000);
  resetTooltipState();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

// a wrapper left mounted would patch the cleared body later (an unhandled «insertBefore of null» under load)
enableAutoUnmount(afterEach);

function setup(props: { text: string; kbd?: Keycaps }) {
  const target = document.createElement('button');
  document.body.append(target);
  const wrapper = mount(CTooltip, { attachTo: document.body, props: { target, ...props } });
  return { target, wrapper };
}

const hover = (target: HTMLElement, pointerType = 'mouse'): void => {
  target.dispatchEvent(new PointerEvent('pointerover', { pointerType, bubbles: true }));
};
const bubble = (): Element | null => document.body.querySelector('[role="tooltip"]');

describe('c-tooltip', () => {
  it('stays open through a press with keep-on-press (a switch’s hint shows the new mode)', async () => {
    const target = document.createElement('button');
    document.body.append(target);
    const wrapper = mount(CTooltip, {
      attachTo: document.body,
      props: { target, text: 'LoRA 18+: Без 18+', keepOnPress: true },
    });
    hover(target);
    vi.advanceTimersByTime(400);
    await wrapper.vm.$nextTick();
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(bubble()).not.toBeNull();
  });

  it('stays down while a floating menu is open over other controls, but a row inside the menu keeps its hint', async () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const menu = mount(CMenu, {
      attachTo: document.body,
      props: { entries: [{ value: 'a', label: 'A' }], anchor, open: true },
    });
    await menu.vm.$nextTick();
    const row = menuRows()[0];
    if (row === undefined) {
      throw new Error('the open menu has a row');
    }

    const behind = setup({ text: 'Copy' });
    hover(behind.target);
    vi.advanceTimersByTime(400);
    await behind.wrapper.vm.$nextTick();
    expect(bubble()).toBeNull();

    const inside = mount(CTooltip, {
      attachTo: document.body,
      props: { target: row, text: 'Row' },
    });
    hover(row);
    vi.advanceTimersByTime(400);
    await inside.vm.$nextTick();
    expect(bubble()).not.toBeNull();
  });

  it('hides on press and on leave, and shows the next one at once', async () => {
    const { target, wrapper } = setup({ text: 'Copy' });
    hover(target);
    vi.advanceTimersByTime(400);
    await wrapper.vm.$nextTick();
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(bubble()).toBeNull();

    hover(target);
    vi.advanceTimersByTime(0);
    await wrapper.vm.$nextTick();
    expect(bubble()).not.toBeNull();
    target.dispatchEvent(
      new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }),
    );
    await wrapper.vm.$nextTick();
    expect(bubble()).toBeNull();
  });

  it('stays up through a bare Shift on its focus host, and goes on any other key', async () => {
    const { target, wrapper } = setup({ text: 'Copy' });
    hover(target);
    vi.advanceTimersByTime(400);
    await wrapper.vm.$nextTick();
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(bubble()).not.toBeNull();
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(bubble()).toBeNull();
  });

  it('never shows for touch or an empty text, and positions through custom properties only', async () => {
    const touch = setup({ text: 'Copy' });
    hover(touch.target, 'touch');
    vi.advanceTimersByTime(1000);
    await touch.wrapper.vm.$nextTick();
    expect(bubble()).toBeNull();

    const empty = setup({ text: '' });
    hover(empty.target);
    vi.advanceTimersByTime(1000);
    await empty.wrapper.vm.$nextTick();
    expect(bubble()).toBeNull();

    const shown = setup({ text: 'Збільшити до 2048' });
    hover(shown.target);
    vi.advanceTimersByTime(400);
    await shown.wrapper.vm.$nextTick();
    expect((bubble() as HTMLElement | null)?.style.getPropertyValue('--tooltip-x')).not.toBe('');
  });

  it('arms on the keyboard focus of its focus host, while the pointer is heard on the target', async () => {
    const host = document.createElement('button');
    const target = document.createElement('span');
    host.append(target);
    document.body.append(host);
    const wrapper = mount(CTooltip, {
      attachTo: document.body,
      props: { target, focusHost: host, text: 'Кадр' },
    });
    host.focus();
    host.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    vi.advanceTimersByTime(400);
    await wrapper.vm.$nextTick();
    expect(bubble()).not.toBeNull();
  });

  describe('a finger', () => {
    const touch = (target: HTMLElement, type: string, x = 10): void => {
      target.dispatchEvent(
        new PointerEvent(type, { pointerType: 'touch', clientX: x, clientY: 10, bubbles: true }),
      );
    };

    it('long-presses the hint open without keycaps, takes it down a moment after the lift and eats that press’s click', async () => {
      const { target, wrapper } = setup({ text: 'Copy', kbd: typedKeys('Ctrl+C') });
      const clicks = vi.fn();
      target.addEventListener('click', clicks);
      touch(target, 'pointerdown');
      vi.advanceTimersByTime(LONG_PRESS_MS - 1);
      await wrapper.vm.$nextTick();
      expect(bubble()).toBeNull();
      vi.advanceTimersByTime(1);
      await wrapper.vm.$nextTick();
      expect(bubble()?.textContent).toBe('Copy');
      touch(target, 'pointerup');
      touch(target, 'pointerout');
      target.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true }));
      expect(clicks).not.toHaveBeenCalled();
      vi.advanceTimersByTime(TOUCH_HINT_MS - 1);
      await wrapper.vm.$nextTick();
      expect(bubble()).not.toBeNull();
      vi.advanceTimersByTime(1);
      await wrapper.vm.$nextTick();
      expect(bubble()).toBeNull();
    });

    it('leaves a short tap to its click and a finger that drifts to the scroll', async () => {
      const { target, wrapper } = setup({ text: 'Copy' });
      const clicks = vi.fn();
      target.addEventListener('click', clicks);
      touch(target, 'pointerdown');
      vi.advanceTimersByTime(LONG_PRESS_MS - 100);
      touch(target, 'pointerup');
      target.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
      vi.advanceTimersByTime(LONG_PRESS_MS * 2);
      await wrapper.vm.$nextTick();
      expect(clicks).toHaveBeenCalledTimes(1);
      expect(bubble()).toBeNull();

      touch(target, 'pointerdown');
      touch(target, 'pointermove', 110);
      vi.advanceTimersByTime(LONG_PRESS_MS * 2);
      await wrapper.vm.$nextTick();
      expect(bubble()).toBeNull();
    });

    it('shows nothing where the target’s long press has a job of its own', async () => {
      const target = document.createElement('button');
      document.body.append(target);
      const wrapper = mount(CTooltip, {
        attachTo: document.body,
        props: { target, text: 'Кадр', noLongPress: true },
      });
      touch(target, 'pointerdown');
      vi.advanceTimersByTime(LONG_PRESS_MS * 2);
      await wrapper.vm.$nextTick();
      expect(bubble()).toBeNull();
    });
  });

  describe('under a pointer that has not moved since a key', () => {
    const key = (): void => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
    };
    const move = (): void => {
      document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
    };

    it('waits for the first move, then opens after its delay', async () => {
      const { target, wrapper } = setup({ text: 'Copy' });
      key();
      hover(target);
      vi.advanceTimersByTime(1000);
      await wrapper.vm.$nextTick();
      expect(bubble()).toBeNull();
      move();
      vi.advanceTimersByTime(400);
      await wrapper.vm.$nextTick();
      expect(bubble()).not.toBeNull();
    });

    it('opens at once for a pointer that moved after the key, and forgets a wait the pointer left', async () => {
      const { target, wrapper } = setup({ text: 'Copy' });
      key();
      hover(target);
      target.dispatchEvent(
        new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }),
      );
      move();
      vi.advanceTimersByTime(1000);
      await wrapper.vm.$nextTick();
      expect(bubble()).toBeNull();
      hover(target);
      vi.advanceTimersByTime(400);
      await wrapper.vm.$nextTick();
      expect(bubble()).not.toBeNull();
    });

    it('still opens on keyboard focus', async () => {
      const { target, wrapper } = setup({ text: 'Copy' });
      key();
      target.focus();
      target.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      vi.advanceTimersByTime(400);
      await wrapper.vm.$nextTick();
      expect(bubble()).not.toBeNull();
    });
  });

  it('arms no hint on focus a closing layer gave back, but does on a Tab to the same button', async () => {
    const { target, wrapper } = setup({ text: 'Черга', kbd: typedKeys('Q') });
    focusBack(target);
    vi.advanceTimersByTime(400);
    await wrapper.vm.$nextTick();
    expect(bubble()).toBeNull();

    target.blur();
    target.focus();
    vi.advanceTimersByTime(400);
    await wrapper.vm.$nextTick();
    expect(bubble()).not.toBeNull();
  });
});
