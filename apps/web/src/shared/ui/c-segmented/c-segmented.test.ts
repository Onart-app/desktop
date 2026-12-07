import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import CSegmented from './index.vue';
import { HOVER_INTENT_MS } from './layer.ts';

const OPTIONS = [
  { value: 'all', label: 'Усі' },
  { value: 'liked', label: 'Вподобані' },
  { value: 'view', icon: 'gallery', title: 'Галерея' },
] as const;

describe('c-segmented', () => {
  it('marks the chosen item with aria-pressed and picks another on click', async () => {
    const wrapper = mount(CSegmented, {
      props: { modelValue: 'all', options: OPTIONS, label: 'Filter' },
    });
    const buttons = wrapper.findAll('button');
    expect(buttons.map((b) => b.attributes('aria-pressed'))).toEqual(['true', 'false', 'false']);
    expect(wrapper.attributes('aria-label')).toBe('Filter');

    await buttons[1]?.trigger('click');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['liked']);
  });

  it('refuses a press on a disabled item and says so with aria-disabled', async () => {
    const wrapper = mount(CSegmented, {
      props: {
        modelValue: 'all',
        options: [
          { value: 'all', label: 'Усі' },
          { value: 'later', label: 'Згодом', disabled: true },
        ],
      },
    });
    const later = wrapper.findAll('button')[1];
    expect(later?.attributes('aria-disabled')).toBe('true');
    expect(wrapper.findAll('button')[0]?.attributes('aria-disabled')).toBeUndefined();
    await later?.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    expect(wrapper.emitted('pick')).toBeUndefined();
  });
});

describe('c-segmented range', () => {
  const options = [
    { value: 'a', label: 'А' },
    { value: 'b', label: 'Б' },
    { value: 'c', label: 'В' },
  ] as const;

  it('lights every item of the run under one background, whatever the model says', () => {
    const wrapper = mount(CSegmented, { props: { modelValue: 'c', options, range: ['a', 'b'] } });
    const buttons = wrapper.findAll('button');
    expect(buttons.map((b) => b.attributes('aria-pressed'))).toEqual(['true', 'true', 'false']);
  });

  it('lights items that are not adjacent too, ignores a value it cannot find, and lights the model when it finds none', () => {
    const lit = (range: readonly string[]) =>
      mount(CSegmented, { props: { modelValue: 'b', options, range } })
        .findAll('button')
        .map((b) => b.attributes('aria-pressed'));
    expect(lit(['a', 'c'])).toEqual(['true', 'false', 'true']);
    expect(lit(['a', 'zz'])).toEqual(['true', 'false', 'false']);
    expect(lit(['zz'])).toEqual(['false', 'true', 'false']);
  });

  it('picks a pressed item of the run, so the owner can step on', async () => {
    const wrapper = mount(CSegmented, { props: { modelValue: 'a', options, range: ['a', 'b'] } });
    await wrapper.findAll('button')[1]?.trigger('click');
    expect(wrapper.emitted('pick')?.[0]).toEqual(['b']);
  });
});

describe('c-segmented floating layer', () => {
  const options = [
    { value: 'a', label: 'А' },
    { value: 'b', label: 'Б' },
    { value: 'c', label: 'В' },
  ] as const;

  afterEach(() => {
    vi.useRealTimers();
  });

  /** The pointer enters an item and rests there long enough for the preview to start (fake timers on). */
  async function rest(wrapper: ReturnType<typeof mount>, index: number): Promise<void> {
    await wrapper.findAll('button')[index]?.trigger('pointerenter');
    await vi.advanceTimersByTimeAsync(HOVER_INTENT_MS);
  }

  it('previews the hovered item alone by default, and nothing for a disabled one', async () => {
    vi.useFakeTimers();
    const wrapper = mount(CSegmented, {
      props: {
        modelValue: 'a',
        options: [...options.slice(0, 2), { value: 'c', label: 'В', disabled: true }],
      },
    });
    await rest(wrapper, 1);
    expect(wrapper.find('.c-segmented__layer_preview').exists()).toBe(true);
    await wrapper.findAll('button')[2]?.trigger('pointerenter');
    expect(wrapper.find('.c-segmented__layer_preview').exists()).toBe(false);
  });

  it('starts no preview for a pass over an item: the pointer must rest, and leaving cancels', async () => {
    vi.useFakeTimers();
    const wrapper = mount(CSegmented, { props: { modelValue: 'a', options } });
    await wrapper.findAll('button')[1]?.trigger('pointerenter');
    await vi.advanceTimersByTimeAsync(HOVER_INTENT_MS - 1);
    expect(wrapper.find('.c-segmented__layer_preview').exists()).toBe(false);
    await wrapper.trigger('pointerleave');
    await vi.advanceTimersByTimeAsync(HOVER_INTENT_MS * 2);
    expect(wrapper.find('.c-segmented__layer_preview').exists()).toBe(false);
  });

  describe('as one Tab stop', () => {
    const stops = (wrapper: ReturnType<typeof mount>): (string | undefined)[] =>
      wrapper.findAll('button').map((b) => b.attributes('tabindex'));

    it('takes Tab at the lit item only, and moves it with the choice', async () => {
      const wrapper = mount(CSegmented, { props: { modelValue: 'liked', options: OPTIONS } });
      expect(stops(wrapper)).toEqual(['-1', '0', '-1']);
      await wrapper.setProps({ modelValue: 'view' });
      expect(stops(wrapper)).toEqual(['-1', '-1', '0']);
    });

    it('walks the items with the arrows, Home and End, stopping at the ends, and keeps those keys to itself', async () => {
      const wrapper = mount(CSegmented, {
        attachTo: document.body,
        props: { modelValue: 'all', options: OPTIONS },
      });
      const buttons = wrapper.findAll('button');
      const press = async (index: number, key: string): Promise<boolean> => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        buttons[index]?.element.dispatchEvent(event);
        await wrapper.vm.$nextTick();
        return event.defaultPrevented;
      };
      buttons[0]?.element.focus();
      expect(await press(0, 'ArrowRight')).toBe(true);
      expect(document.activeElement).toBe(buttons[1]?.element);
      // the stop follows the focus, and the model is untouched until a press picks
      expect(stops(wrapper)).toEqual(['-1', '0', '-1']);
      expect(wrapper.emitted('update:modelValue')).toBeUndefined();
      await press(1, 'End');
      expect(document.activeElement).toBe(buttons[2]?.element);
      await press(2, 'ArrowRight');
      expect(document.activeElement).toBe(buttons[2]?.element);
      await press(2, 'Home');
      expect(document.activeElement).toBe(buttons[0]?.element);
      expect(await press(0, 'a')).toBe(false);
      wrapper.unmount();
    });
  });
});
