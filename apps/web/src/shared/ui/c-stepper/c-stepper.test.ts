import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

import { setLanguage, w } from '../../i18n/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CStepper from './index.vue';

const mountStepper = (modelValue = 4, attach = false) =>
  mount(CStepper, {
    props: {
      modelValue,
      label: 'Кількість',
      min: 1,
      max: 8,
      lessLabel: 'Менше кадрів',
      moreLabel: 'Більше кадрів',
      'onUpdate:modelValue': (value: number) => {
        void wrapper.setProps({ modelValue: value });
      },
    },
    ...(attach ? { attachTo: document.body } : {}),
  });
let wrapper: ReturnType<typeof mountStepper>;

/** A wheel over the cell; the event tells whether the page's own scrolling was kept. */
async function wheelOver(deltaY: number): Promise<WheelEvent> {
  const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
  wrapper.get('.c-stepper').element.dispatchEvent(event);
  await wrapper.vm.$nextTick();
  return event;
}

const field = () => wrapper.get<HTMLInputElement>('input[aria-label="Кількість"]');
const less = () => wrapper.get<HTMLButtonElement>('[aria-label="Менше кадрів"]');
const more = () => wrapper.get<HTMLButtonElement>('[aria-label="Більше кадрів"]');

describe('c-stepper', () => {
  it('types the number on a click anywhere in the cell but on − and +', async () => {
    const cell = mount(CStepper, {
      props: { modelValue: 2, label: 'Кількість', min: 1, max: 8, prefix: '×', bare: true },
      attachTo: document.body,
    });
    const input = cell.get<HTMLInputElement>('input').element;
    await cell.get('.c-stepper__prefix').trigger('pointerdown');
    await cell.get('.c-stepper__prefix').trigger('click');
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 1]);
    // a click in the field being typed leaves the caret where it lands: nothing is selected again
    input.setSelectionRange(1, 1);
    await cell.get('input').trigger('pointerdown');
    await cell.get('input').trigger('click');
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 1]);
    // − and + step and never send the focus into the field
    input.blur();
    await cell.get('[aria-label="Більше"]').trigger('pointerdown');
    await cell.get('[aria-label="Більше"]').trigger('click');
    expect(document.activeElement).not.toBe(input);
    expect(cell.emitted('update:modelValue')?.at(-1)).toEqual([3]);
    cell.unmount();
  });

  it('turns by the wheel only while the cell holds the focus, and leaves the wheel to the page otherwise', async () => {
    wrapper = mountStepper(4, true);
    const over = await wheelOver(-100);
    expect(wrapper.props('modelValue')).toBe(4);
    expect(over.defaultPrevented).toBe(false);

    field().element.focus();
    const up = await wheelOver(-100);
    expect(wrapper.props('modelValue')).toBe(5);
    expect(up.defaultPrevented).toBe(true);

    field().element.blur();
    await wheelOver(100);
    expect(wrapper.props('modelValue')).toBe(5);
    wrapper.unmount();
  });

  it('steps by one with − and +, the wheel and the arrows, and stops at the ends', async () => {
    wrapper = mountStepper(7, true);
    await more().trigger('click');
    expect(field().element.value).toBe('8');
    expect(more().element.disabled).toBe(true);
    field().element.focus();
    await wheelOver(-100);
    expect(wrapper.props('modelValue')).toBe(8);
    await field().trigger('keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    await wheelOver(100);
    expect(field().element.value).toBe('6');
    for (let i = 0; i < 8; i += 1) {
      await less().trigger('click');
    }
    expect(wrapper.props('modelValue')).toBe(1);
    expect(less().element.disabled).toBe(true);
    expect(more().element.disabled).toBe(false);
    wrapper.unmount();
  });

  it('takes a typed number in range at once, clamps one out of range and restores anything else', async () => {
    wrapper = mountStepper(4);
    await field().setValue('6');
    expect(wrapper.props('modelValue')).toBe(6);
    await field().setValue('12');
    expect(wrapper.props('modelValue')).toBe(6);
    await field().trigger('blur');
    expect(wrapper.props('modelValue')).toBe(8);
    expect(field().element.value).toBe('8');
    await field().setValue('абв');
    await field().trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(field().element.value).toBe('8');
    expect(wrapper.props('modelValue')).toBe(8);
  });

  it('keeps a half-typed number and sends nothing when the window loses focus (Alt+Tab), and takes it on the next real blur', async () => {
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    wrapper = mountStepper(4);
    await field().setValue('12');
    await field().trigger('blur');
    expect(wrapper.props('modelValue')).toBe(4);
    expect(field().element.value).toBe('12');
    hasFocus.mockReturnValue(true);
    await field().trigger('blur');
    expect(wrapper.props('modelValue')).toBe(8);
    hasFocus.mockRestore();
  });
});

describe('a disabled c-stepper', () => {
  it('changes nothing by −, +, typing, the arrows or the wheel, and stays focusable with its reason', async () => {
    wrapper = mount(CStepper, {
      props: {
        modelValue: 4,
        label: 'Кількість',
        lessLabel: 'Менше кадрів',
        moreLabel: 'Більше кадрів',
        min: 1,
        max: 8,
        disabled: true,
        hint: 'Редагування робить один кадр',
      },
      attachTo: document.body,
    });
    expect(wrapper.get('.c-stepper').attributes('aria-disabled')).toBe('true');
    expect([less().element.disabled, more().element.disabled]).toEqual([true, true]);
    expect(field().element.readOnly).toBe(true);
    field().element.focus();
    expect(document.activeElement).toBe(field().element);
    await more().trigger('click');
    await field().setValue('6');
    await field().trigger('keydown', { key: 'ArrowUp', code: 'ArrowUp' });
    await field().trigger('keydown', { key: 'Enter', code: 'Enter' });
    await wheelOver(-100);
    await field().trigger('blur');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    wrapper.unmount();
  });
});

describe('a settled c-stepper', () => {
  it('takes a typed number only on Enter or blur, once, and keeps − and + out of the Tab order when asked', async () => {
    wrapper = mount(CStepper, {
      props: {
        modelValue: 4,
        label: 'Кількість',
        lessLabel: 'Менше кадрів',
        moreLabel: 'Більше кадрів',
        min: 1,
        max: 64,
        settled: true,
        offTab: true,
      },
    });
    await field().setValue('12');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    await field().trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.emitted('update:modelValue')).toEqual([[12]]);
    expect(less().attributes('tabindex')).toBe('-1');
    expect(more().attributes('tabindex')).toBe('-1');
  });
});

describe('c-stepper over stops', () => {
  it('steps to the neighbouring stop, takes a typed number only on a stop and lands any other on the nearest one', async () => {
    wrapper = mount(CStepper, {
      props: {
        modelValue: 100,
        label: 'Масштаб',
        stops: [90, 100, 110, 125],
        suffix: '%',
        'onUpdate:modelValue': (value: number) => {
          void wrapper.setProps({ modelValue: value });
        },
      },
    });
    const input = () => wrapper.get<HTMLInputElement>('input');
    const press = (label: string) => wrapper.get<HTMLButtonElement>(`[aria-label="${label}"]`);
    await press(w().web.shared.ui.stepper.more).trigger('click');
    expect(wrapper.props('modelValue')).toBe(110);
    await press(w().web.shared.ui.stepper.more).trigger('click');
    expect(press(w().web.shared.ui.stepper.more).element.disabled).toBe(true);
    await input().setValue('9');
    expect(wrapper.props('modelValue')).toBe(125);
    await input().setValue('90');
    expect(wrapper.props('modelValue')).toBe(90);
    expect(press(w().web.shared.ui.stepper.less).element.disabled).toBe(true);
    await input().setValue('106');
    await input().trigger('blur');
    expect(wrapper.props('modelValue')).toBe(110);
  });
});

describe('c-stepper words', () => {
  it('names its buttons in the language now, after a switch', async () => {
    await setLanguage('uk', ['uk-UA']);
    const bare = mount(CStepper, { props: { modelValue: 2, label: 'n', min: 1, max: 8 } });
    const less = () => bare.findAllComponents(CIconButton)[0]?.props('label');
    expect(less()).toBe(w().web.shared.ui.stepper.less);
    const before = less();
    await setLanguage('en', ['en-GB']);
    await bare.vm.$nextTick();
    expect(less()).toBe(w().web.shared.ui.stepper.less);
    expect(less()).not.toBe(before);
    await setLanguage('uk', ['uk-UA']);
  });
});
