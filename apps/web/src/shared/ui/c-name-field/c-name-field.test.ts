import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import CNameField from './index.vue';

import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../../testing/until.ts';

const wrappers: VueWrapper[] = [];
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) {
    wrapper.unmount();
  }
});

const mountField = (
  save: (name: string) => Promise<boolean> = () => Promise.resolve(true),
  props: Record<string, unknown> = {},
  slots: Record<string, string> = {},
) => {
  const wrapper = mount(CNameField, {
    props: {
      name: 'Banner',
      save,
      text: 'title',
      label: 'Collection name',
      maxlength: 64,
      ...props,
    },
    slots: { aside: '<span class="aside">14</span>', ...slots },
    attachTo: document.body,
  });
  wrappers.push(wrapper);
  return wrapper;
};

const typeInto = async (wrapper: ReturnType<typeof mountField>, text: string) => {
  const input = wrapper.get('input');
  await input.trigger('focus');
  await input.setValue(text);
  return input;
};

describe('c-name-field', () => {
  it.each([
    ['the same name', 'Banner'],
    ['the same name with spaces', '  Banner '],
    ['only spaces', '   '],
    ['nothing', ''],
  ])('offers no ✓ for %s', async (_label, text) => {
    const wrapper = mountField();
    await typeInto(wrapper, text);
    expect(wrapper.get('.c-name-field__check').attributes('aria-hidden')).toBe('true');
    expect(wrapper.get('.c-name-field__check').attributes('tabindex')).toBe('-1');
  });

  it('saves the trimmed name on Enter, then goes back to rest and closes', async () => {
    const save = vi.fn(() => Promise.resolve(true));
    const wrapper = mountField(save);
    const input = await typeInto(wrapper, '  Logo ');
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await until(() => {
      expect(wrapper.emitted('close')).toHaveLength(1);
    });
    expect(save).toHaveBeenCalledExactlyOnceWith('Logo');
    expect(wrapper.find('.aside').exists()).toBe(true);
  });

  it('closes on Enter when the name is unchanged, without a save, and stays on an empty draft', async () => {
    const save = vi.fn(() => Promise.resolve(true));
    const wrapper = mountField(save);
    const empty = await typeInto(wrapper, '');
    await empty.trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.emitted('close')).toBeUndefined();

    const input = await typeInto(wrapper, ' Banner ');
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });

    expect(wrapper.emitted('close')).toHaveLength(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('saves on the ✓ click and keeps the focus on its mousedown', async () => {
    const save = vi.fn(() => Promise.resolve(true));
    const wrapper = mountField(save);
    await typeInto(wrapper, 'Logo');
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    wrapper.get('.c-name-field__check').element.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    await wrapper.get('.c-name-field__check').trigger('click');
    await until(() => {
      expect(wrapper.emitted('close')).toHaveLength(1);
    });
    expect(save).toHaveBeenCalledExactlyOnceWith('Logo');
  });

  it('keeps the text and the focus when the save answers false, and does not close', async () => {
    const wrapper = mountField(() => Promise.resolve(false));
    const input = await typeInto(wrapper, 'Logo');
    input.element.focus();
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await until(() => {
      expect(document.activeElement).toBe(input.element);
    });
    expect(input.element.value).toBe('Logo');
    expect(wrapper.get('.c-name-field__check').attributes('aria-hidden')).toBeUndefined();
    expect(wrapper.emitted('close')).toBeUndefined();
  });

  it('does not save twice while the first save runs', async () => {
    let release: (stored: boolean) => void = () => undefined;
    const save = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve;
        }),
    );
    const wrapper = mountField(save);
    const input = await typeInto(wrapper, 'Logo');
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    release(true);
    await until(() => {
      expect(wrapper.emitted('close')).toHaveLength(1);
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('drops the typed name on Esc, closes, and the key does not reach the window', async () => {
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    const save = vi.fn(() => Promise.resolve(true));
    const wrapper = mountField(save);
    const input = await typeInto(wrapper, 'Logo');

    await input.trigger('keydown', { key: 'Escape', code: 'Escape' });

    window.removeEventListener('keydown', seen);
    expect(seen).not.toHaveBeenCalled();
    expect(input.element.value).toBe('Banner');
    expect(wrapper.emitted('close')).toHaveLength(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('drops the typed name when the focus leaves and closes once', async () => {
    const save = vi.fn(() => Promise.resolve(true));
    const wrapper = mountField(save);
    const input = await typeInto(wrapper, 'Logo');
    await input.trigger('blur');
    expect(input.element.value).toBe('Banner');
    expect(wrapper.emitted('close')).toHaveLength(1);
    await input.trigger('blur');
    expect(wrapper.emitted('close')).toHaveLength(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps the typed name when the window loses focus (Alt+Tab), with or without saveOnBlur', async () => {
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const save = vi.fn(() => Promise.resolve(true));
    const wrapper = mountField(save, { saveOnBlur: true });
    const input = await typeInto(wrapper, 'Logo');
    await input.trigger('blur');
    expect(input.element.value).toBe('Logo');
    expect(wrapper.emitted('close')).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
    hasFocus.mockRestore();
  });

  it('shows a changed name prop at rest but does not replace the text being typed', async () => {
    const wrapper = mountField();
    await wrapper.setProps({ name: 'Poster' });
    expect(wrapper.get('input').element.value).toBe('Poster');
    await typeInto(wrapper, 'My text');
    await wrapper.setProps({ name: 'Other' });
    expect(wrapper.get('input').element.value).toBe('My text');
  });

  it('focuses and selects the name on mount with autofocus', async () => {
    const wrapper = mountField(undefined, { autofocus: true });
    const input = wrapper.get('input').element;
    expect(document.activeElement).toBe(input);
    await nextTick();
    await nextTick();
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'Banner'.length]);
  });

  it('with keepFocus a save leaves the focus in the field, Esc drops a typed name and stays, and Esc on an unchanged name is left to the row', async () => {
    const wrapper = mountField(undefined, { keepFocus: true });
    const input = await typeInto(wrapper, 'Logo');
    input.element.focus();
    await input.trigger('keydown', { key: 'Escape', code: 'Escape' });
    expect(input.element.value).toBe('Banner');
    expect(document.activeElement).toBe(input.element);

    const seen = vi.fn((event: Event) => event.defaultPrevented);
    document.body.addEventListener('keydown', seen);
    await input.trigger('keydown', { key: 'Escape', code: 'Escape' });
    document.body.removeEventListener('keydown', seen);
    expect(seen).toHaveReturnedWith(false);

    await input.setValue('Logo');
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await until(() => {
      expect(wrapper.emitted('close')).toHaveLength(2);
    });
    expect(document.activeElement).toBe(input.element);
  });

  it('says a taken name in place: Enter and the ✓ store nothing, and leaving drops it instead of saving', async () => {
    const save = vi.fn(() => Promise.resolve(true));
    const wrapper = mountField(save, {
      saveOnBlur: true,
      taken: (name: string) => name.toLowerCase() === 'logo',
    });
    const input = await typeInto(wrapper, 'LOGO');
    expect(input.attributes('aria-invalid')).toBe('true');

    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await wrapper.get('.c-name-field__check').trigger('click');
    expect(save).not.toHaveBeenCalled();
    expect(wrapper.emitted('close')).toBeUndefined();

    await input.setValue('Poster');
    expect(input.attributes('aria-invalid')).toBeUndefined();
    await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    await until(() => {
      expect(save).toHaveBeenCalledExactlyOnceWith('Poster');
    });

    await typeInto(wrapper, 'Logo');
    await input.trigger('blur');
    expect(save).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('close')).toHaveLength(2);
  });
});
