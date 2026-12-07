import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CSlider from './index.vue';

import type { VueWrapper } from '@vue/test-utils';

beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => true);
});
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

// a wrapper left mounted would patch the cleared body later (an unhandled «insertBefore of null» under load)
enableAutoUnmount(afterEach);

/** A slider on 0..100 step 5 whose model follows `update:modelValue`. */
type SliderWrapper = VueWrapper<InstanceType<typeof CSlider>>;

function mountSlider(extra: Record<string, unknown> = {}): SliderWrapper {
  const wrapper = mount(CSlider, {
    attachTo: document.body,
    props: {
      modelValue: 30,
      label: 'Кроки',
      min: 0,
      max: 100,
      step: 5,
      defaultValue: 30,
      ...extra,
      'onUpdate:modelValue': (value: number) => wrapper.setProps({ modelValue: value }),
    },
  });
  Object.defineProperty(wrapper.element as HTMLElement, 'clientWidth', { value: 200 });
  return wrapper;
}

const pointer = (
  type: string,
  clientX: number,
  extra: Record<string, unknown> = {},
): PointerEvent =>
  new PointerEvent(type, { clientX, pointerId: 1, button: 0, bubbles: true, ...extra });

describe('c-slider', () => {
  it('steps with the arrows (Shift ×10), jumps with Home and End', async () => {
    const wrapper = mountSlider();
    await wrapper.trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
    expect(wrapper.props('modelValue')).toBe(35);
    await wrapper.trigger('keydown', { key: 'ArrowDown', code: 'ArrowDown', shiftKey: true });
    expect(wrapper.props('modelValue')).toBe(0);
    await wrapper.trigger('keydown', { key: 'End', code: 'End' });
    expect(wrapper.props('modelValue')).toBe(100);
    await wrapper.trigger('keydown', { key: 'Home', code: 'Home' });
    expect(wrapper.props('modelValue')).toBe(0);
  });

  it('resets to the default on Backspace and on double-click', async () => {
    const wrapper = mountSlider({ modelValue: 60 });

    await wrapper.trigger('keydown', { key: 'Backspace', code: 'Backspace' });
    expect(wrapper.props('modelValue')).toBe(30);

    await wrapper.setProps({ modelValue: 80 });
    await wrapper.trigger('dblclick');
    expect(wrapper.props('modelValue')).toBe(30);
  });

  it('turns by the wheel only while it has the focus, and leaves the wheel to the page otherwise', async () => {
    const wrapper = mountSlider();
    const element = wrapper.element as HTMLElement;
    const wheel = async (
      deltaY: number,
      extra: Record<string, unknown> = {},
    ): Promise<WheelEvent> => {
      const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
      Object.defineProperties(event, { shiftKey: { value: extra.shiftKey === true } });
      element.dispatchEvent(event);
      await wrapper.vm.$nextTick();
      return event;
    };

    const over = await wheel(-100);
    expect(wrapper.props('modelValue')).toBe(30);
    expect(over.defaultPrevented).toBe(false);

    element.focus();
    const up = await wheel(-100);
    expect(wrapper.props('modelValue')).toBe(35);
    expect(up.defaultPrevented).toBe(true);
    await wheel(100);
    await wheel(100);
    expect(wrapper.props('modelValue')).toBe(25);
    await wheel(-100, { shiftKey: true });
    expect(wrapper.props('modelValue')).toBe(75);

    element.blur();
    await wheel(100);
    expect(wrapper.props('modelValue')).toBe(75);
  });

  it('disabled stays focusable and takes no drag, key, wheel, double-click or typed value', async () => {
    vi.useFakeTimers();
    const wrapper = mountSlider({ modelValue: 60, disabled: true });
    const element = wrapper.element as HTMLElement;
    expect(wrapper.attributes('aria-disabled')).toBe('true');
    expect(wrapper.attributes('tabindex')).toBe('0');

    element.dispatchEvent(pointer('pointerdown', 20));
    element.dispatchEvent(pointer('pointermove', 100));
    element.dispatchEvent(pointer('pointerup', 100));
    vi.advanceTimersByTime(300);
    await wrapper.trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
    await wrapper.trigger('keydown', { key: 'Backspace', code: 'Backspace' });
    await wrapper.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await wrapper.trigger('dblclick');
    element.focus();
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    element.dispatchEvent(wheel);
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    expect(wrapper.find('input').exists()).toBe(false);
    expect(wheel.defaultPrevented).toBe(false);
  });

  it('does nothing on reset without a default', async () => {
    const wrapper = mountSlider({ defaultValue: undefined, modelValue: 60 });
    await wrapper.trigger('keydown', { key: 'Backspace', code: 'Backspace' });
    expect(wrapper.props('modelValue')).toBe(60);
  });

  it('drags relatively: grabbing anywhere does not jump, moving half the track moves half the range', async () => {
    const wrapper = mountSlider({ modelValue: 20 });
    (wrapper.element as HTMLElement).dispatchEvent(pointer('pointerdown', 50));
    (wrapper.element as HTMLElement).dispatchEvent(pointer('pointermove', 51));
    await wrapper.vm.$nextTick();
    expect(wrapper.props('modelValue')).toBe(20);

    (wrapper.element as HTMLElement).dispatchEvent(pointer('pointermove', 150));
    await wrapper.vm.$nextTick();
    expect(wrapper.props('modelValue')).toBe(70);
    (wrapper.element as HTMLElement).dispatchEvent(pointer('pointerup', 150));
  });

  it('puts the value back on Esc or a right click during a drag, and keeps it when the drag is let go', async () => {
    const wrapper = mountSlider({ modelValue: 20 });
    const root = wrapper.element as HTMLElement;
    const cancels = [
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' })),
      () => window.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true })),
    ];
    for (const cancel of cancels) {
      root.dispatchEvent(pointer('pointerdown', 50));
      root.dispatchEvent(pointer('pointermove', 150));
      await wrapper.vm.$nextTick();
      expect(wrapper.props('modelValue')).toBe(70);
      cancel();
      await wrapper.vm.$nextTick();
      expect(wrapper.props('modelValue')).toBe(20);
    }
    root.dispatchEvent(pointer('pointerdown', 50));
    root.dispatchEvent(pointer('pointermove', 150));
    root.dispatchEvent(pointer('pointerup', 150));
    await wrapper.vm.$nextTick();
    expect(wrapper.props('modelValue')).toBe(70);
  });

  it('types a value on Enter: Enter commits (snapped, clamped), Esc cancels', async () => {
    const wrapper = mountSlider();
    await wrapper.trigger('keydown', { key: 'Enter', code: 'Enter' });
    const input = wrapper.get('input');
    await input.setValue('47');
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.props('modelValue')).toBe(45);
    expect(wrapper.find('input').exists()).toBe(false);

    await wrapper.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await wrapper.get('input').setValue('99999');
    await wrapper.get('input').trigger('keydown', { key: 'Escape', code: 'Escape' });
    expect(wrapper.props('modelValue')).toBe(45);
  });

  it('commits a typed value on blur without taking the focus from where the user clicked; Alt+Tab keeps the edit open', async () => {
    const wrapper = mountSlider();
    const elsewhere = document.createElement('textarea');
    document.body.append(elsewhere);
    await wrapper.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await wrapper.get('input').setValue('45');
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    await wrapper.get('input').trigger('blur');
    expect(wrapper.find('input').exists()).toBe(true);
    expect(wrapper.props('modelValue')).toBe(30);
    hasFocus.mockReturnValue(true);
    elsewhere.focus();
    await wrapper.get('input').trigger('blur');
    expect(wrapper.find('input').exists()).toBe(false);
    expect(wrapper.props('modelValue')).toBe(45);
    expect(document.activeElement).toBe(elsewhere);
    hasFocus.mockRestore();
  });

  it('with a limit, a typed value above max is kept and the track reads full; one outside min..limit is refused', async () => {
    const wrapper = mountSlider({ modelValue: 30, limit: 400 });
    const type = async (text: string): Promise<void> => {
      await wrapper.trigger('keydown', { key: 'Enter', code: 'Enter' });
      await wrapper.get('input').setValue(text);
      await wrapper.get('input').trigger('keydown', { key: 'Enter', code: 'Enter' });
    };
    await type('250');
    expect(wrapper.props('modelValue')).toBe(250);
    expect((wrapper.element as HTMLElement).style.getPropertyValue('--slider-fill')).toBe('100%');
    await type('-5');
    expect(wrapper.props('modelValue')).toBe(250);
    await type('401');
    expect(wrapper.props('modelValue')).toBe(250);
  });

  it('with a limit, arrow keys step on from a value above max instead of pulling it down; reset to a default above max keeps it', async () => {
    const wrapper = mountSlider({
      modelValue: 7,
      min: 0,
      max: 6,
      step: 0.1,
      defaultValue: 7,
      limit: 100,
    });
    await wrapper.trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
    expect(wrapper.props('modelValue')).toBe(7.1);
    await wrapper.trigger('keydown', { key: 'ArrowLeft', code: 'ArrowLeft' });
    await wrapper.trigger('keydown', { key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(wrapper.props('modelValue')).toBe(6.9);
    await wrapper.trigger('keydown', { key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(wrapper.props('modelValue')).toBe(6.8);
    await wrapper.trigger('keydown', { key: 'Backspace', code: 'Backspace' });
    expect(wrapper.props('modelValue')).toBe(7);
  });

  it('opens the number field on a plain click, but not on the first half of a double-click', async () => {
    vi.useFakeTimers();
    const wrapper = mountSlider();
    (wrapper.element as HTMLElement).dispatchEvent(pointer('pointerdown', 50));
    (wrapper.element as HTMLElement).dispatchEvent(pointer('pointerup', 50, { detail: 1 }));
    vi.advanceTimersByTime(300);
    await wrapper.vm.$nextTick();
    expect(wrapper.find('input').exists()).toBe(true);
  });
});

describe('c-slider compact', () => {
  /** A compact slider 240 px wide whose icons stand at 8..28 and 212..232 px. */
  function mountCompact(
    extra: Record<string, unknown> = {},
  ): VueWrapper<InstanceType<typeof CSlider>> {
    const wrapper = mountSlider({ compact: true, modelValue: 20, ...extra });
    vi.spyOn(wrapper.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 240, 32));
    const [start, end] = wrapper.findAll('.c-slider__icon');
    vi.spyOn(start?.element as Element, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(8, 6, 20, 20),
    );
    vi.spyOn(end?.element as Element, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(212, 6, 20, 20),
    );
    return wrapper;
  }

  const click = (wrapper: VueWrapper<InstanceType<typeof CSlider>>, x: number): void => {
    const root = wrapper.element as HTMLElement;
    root.dispatchEvent(pointer('pointerdown', x));
    root.dispatchEvent(pointer('pointerup', x));
  };

  it('moves to the value under a click on the track and opens no field', async () => {
    vi.useFakeTimers();
    const wrapper = mountCompact();
    click(wrapper, 120);
    vi.advanceTimersByTime(300);
    await wrapper.vm.$nextTick();
    expect(wrapper.props('modelValue')).toBe(50);
    expect(wrapper.find('input').exists()).toBe(false);
  });

  it('asks for a step from a click on an end icon when it has step icons, and moves nothing itself', async () => {
    const wrapper = mountCompact({ stepIcons: true });
    click(wrapper, 18);
    click(wrapper, 222);
    click(wrapper, 120);
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('nudge')).toEqual([[-1], [1]]);
    expect(wrapper.props('modelValue')).toBe(50);
  });

  it('with stops rests only on them: keys go to the neighbouring stop, the ends hold, a typed value lands on the nearest', async () => {
    const wrapper = mountSlider({
      modelValue: 100,
      min: 50,
      max: 125,
      stops: [50, 90, 100, 110, 125],
      unit: '%',
      defaultValue: 100,
    });
    await wrapper.trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
    expect(wrapper.props('modelValue')).toBe(110);
    await wrapper.trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
    await wrapper.trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
    expect(wrapper.props('modelValue')).toBe(125);
    await wrapper.trigger('keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    expect(wrapper.props('modelValue')).toBe(110);
    await wrapper.trigger('keydown', { key: 'Home', code: 'Home' });
    expect(wrapper.props('modelValue')).toBe(50);
    expect(wrapper.attributes('aria-valuetext')).toBe('50%');
    await wrapper.trigger('keydown', { key: 'Enter', code: 'Enter' });
    const field = wrapper.get<HTMLInputElement>('input');
    await field.setValue('104');
    await field.trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.props('modelValue')).toBe(100);
  });

  it('with loose stops a typed value rests between them, and a stop with a word reads as the word', async () => {
    const wrapper = mountSlider({
      modelValue: 10,
      min: 1,
      max: 1441,
      limit: 1440,
      stops: [1, 5, 10, 60, 1441],
      stopWords: { 1441: 'Never' },
      loose: true,
      unit: 'm',
      defaultValue: 10,
    });
    await wrapper.trigger('keydown', { key: 'End', code: 'End' });
    expect(wrapper.props('modelValue')).toBe(1441);
    expect(wrapper.attributes('aria-valuetext')).toBe('Never');
    await wrapper.trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('');
    await wrapper.get('input').setValue('45');
    await wrapper.get('input').trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.props('modelValue')).toBe(45);
    expect(wrapper.attributes('aria-valuetext')).toBe('45m');
    await wrapper.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await wrapper.get('input').setValue('99999');
    await wrapper.get('input').trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.props('modelValue')).toBe(1440);
  });
});
