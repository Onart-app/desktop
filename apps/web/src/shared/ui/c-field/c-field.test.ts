import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { until } from '../../../testing/until.ts';
import { w } from '../../i18n/index.ts';
import { useActStore } from '../../lib/index.ts';
import { clearToasts } from '../c-toast-host/toasts.ts';
import CField from './index.vue';

beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(() => {
  clearToasts();
});

describe('c-field', () => {
  it('shows the value, takes input as v-model and labels the input', async () => {
    const wrapper = mount(CField, { props: { modelValue: 'cat', label: 'Prompt' } });
    const input = wrapper.get('input');
    expect(input.element.value).toBe('cat');
    expect(wrapper.get('label').attributes('for')).toBe(input.attributes('id'));

    await input.setValue('dog');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['dog']);
  });

  it('keeps the clear × beside a status mark: the `state` slot stands before it, not in its place', () => {
    const wrapper = mount(CField, {
      props: { modelValue: 'http://x', label: 'Сервер', cell: true },
      slots: { state: '<i data-testid="mark" />' },
    });
    expect(wrapper.find('[data-testid="mark"]').exists()).toBe(true);
    expect(wrapper.find('.c-field__clear').exists()).toBe(true);
  });

  it('shows the clear × only while there is text, and clears on it', async () => {
    const wrapper = mount(CField, { props: { modelValue: '', label: 'Негатив' } });
    expect(wrapper.find('.c-field__clear').exists()).toBe(false);

    await wrapper.setProps({ modelValue: 'розмито' });
    await wrapper.get('.c-field__clear').trigger('click');
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['']);
    expect(wrapper.emitted('clear')).toHaveLength(1);
  });

  it('shows the × of a clear-on-focus field only while it has focus, and clears on a press that keeps it', async () => {
    const wrapper = mount(CField, {
      props: { modelValue: '9240', clearOnFocus: true, label: 'Порт' },
      attachTo: document.body,
    });
    expect(wrapper.find('.c-field__clear').exists()).toBe(false);

    await wrapper.get('input').trigger('focusin');
    expect(wrapper.find('.c-field__clear').exists()).toBe(true);

    await wrapper.get('input').trigger('focusout');
    expect(wrapper.find('.c-field__clear').exists()).toBe(false);
    wrapper.unmount();
  });

  it('reads and places the caret of its input', () => {
    const wrapper = mount(CField, {
      attachTo: document.body,
      props: { modelValue: 'gold coin', multiline: true, placeholder: 'Prompt' },
    });
    const field = wrapper.vm as unknown as {
      caret: () => { start: number; end: number };
      setCaret: (position: number) => void;
    };
    field.setCaret(5);
    expect(field.caret()).toEqual({ start: 5, end: 5 });
    expect(document.activeElement).toBe(wrapper.get('textarea').element);
    wrapper.unmount();
  });
});

describe('the × is an act of the history', () => {
  const noop = (): void => undefined;

  /** A field whose owner keeps the value, as a `v-model` does. */
  function owned(extra: Record<string, unknown> = {}) {
    const wrapper = mount(CField, {
      attachTo: document.body,
      props: {
        modelValue: 'gold coin',
        label: 'Prompt',
        'onUpdate:modelValue': (value: string) => {
          void wrapper.setProps({ modelValue: value });
        },
        ...extra,
      },
    });
    return wrapper;
  }

  /** Presses a chord in the field; says whether the field took the key from the browser. */
  function press(wrapper: ReturnType<typeof owned>, init: KeyboardEventInit): boolean {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    wrapper.get('input').element.dispatchEvent(event);
    return event.defaultPrevented;
  }
  const UNDO = { code: 'KeyZ', ctrlKey: true };
  const REDO = { code: 'KeyY', ctrlKey: true };

  it('records a row without a toast; Ctrl+Z in the field brings the text back and Ctrl+Y clears again', async () => {
    const act = useActStore();
    const wrapper = owned();
    await wrapper.get('.c-field__clear').trigger('click');
    expect(act.rows.map((row) => [row.label, row.state])).toEqual([
      [w().web.shared.ui.field.clearedNamed('Prompt'), 'done'],
    ]);
    expect(wrapper.props('modelValue')).toBe('');

    expect(press(wrapper, UNDO)).toBe(true);
    await until(() => {
      expect(wrapper.props('modelValue')).toBe('gold coin');
    });
    expect(press(wrapper, REDO)).toBe(true);
    await until(() => {
      expect(wrapper.props('modelValue')).toBe('');
    });
    expect(act.rows).toHaveLength(1);
    wrapper.unmount();
  });

  it('gives the keys back to the browser once the user types, or when another row stands between', async () => {
    const act = useActStore();
    const typed = owned();
    await typed.get('.c-field__clear').trigger('click');
    await typed.get('input').setValue('cat');
    expect(press(typed, UNDO)).toBe(false);
    expect(act.rows[0]?.state).toBe('done');
    typed.unmount();

    const behind = owned({ clearName: 'Опис' });
    await behind.get('.c-field__clear').trigger('click');
    act.record({ mark: 'setting', label: 'інший акт', undo: noop, redo: noop });
    expect(press(behind, UNDO)).toBe(false);
    behind.unmount();
  });

  it('with clear-row="false" makes no row and takes the owner\'s, the one recorded after the ×', async () => {
    const act = useActStore();
    act.record({ mark: 'setting', label: 'раніше', undo: noop, redo: noop });
    const wrapper = owned({ clearRow: false });
    await wrapper.get('.c-field__clear').trigger('click');
    expect(act.rows).toHaveLength(1);
    // before the owner's row stands, the older row is not the ×'s
    expect(press(wrapper, UNDO)).toBe(false);

    let undone = false;
    act.record({
      mark: 'setting',
      label: 'Коментар видалено',
      undo: () => {
        undone = true;
      },
      redo: noop,
    });
    expect(press(wrapper, UNDO)).toBe(true);
    await until(() => {
      expect(undone).toBe(true);
    });
    wrapper.unmount();
  });

  it('with clear-row="false" over grey rows leaves them to the journal and still takes the owner\'s row, which cut them', async () => {
    const act = useActStore();
    act.record({ mark: 'setting', label: 'раніше', undo: noop, redo: noop });
    await act.flipLatest('undo');
    const wrapper = owned({ clearRow: false });
    await wrapper.get('.c-field__clear').trigger('click');
    // before the owner's row stands, the grey row is not the ×'s
    expect(press(wrapper, REDO)).toBe(false);

    act.record({ mark: 'setting', label: 'Коментар видалено', undo: noop, redo: noop });
    expect(act.rows).toHaveLength(1);
    expect(press(wrapper, UNDO)).toBe(true);
    await until(() => {
      expect(act.rows[0]?.state).toBe('undone');
    });
    wrapper.unmount();
  });

  it('records nothing for a secret, and the row it made is dead after it unmounts', async () => {
    const act = useActStore();
    const secret = owned({ secret: true });
    await secret.get('.c-field__clear').trigger('click');
    expect(act.rows).toHaveLength(0);
    expect(press(secret, UNDO)).toBe(false);
    secret.unmount();

    const wrapper = owned();
    await wrapper.get('.c-field__clear').trigger('click');
    wrapper.unmount();
    expect(act.rows.map((row) => row.state)).toEqual(['dead']);
  });
});
