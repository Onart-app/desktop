import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';

import { auditHandler } from '../testing/shortcut-audit.ts';
import { isReloadKey, useReloadKeys } from './reload-keys.ts';

describe('the reload keys against the shortcuts list', () => {
  it('read exactly Ctrl+R and F5, and nothing else', () => {
    auditHandler('app', (event) => (isReloadKey(event) ? 'reload' : null), {
      'Ctrl+KeyR': 'reload',
      F5: 'reload',
    });
  });
});

describe('useReloadKeys', () => {
  const wrappers: ReturnType<typeof mount>[] = [];
  afterEach(() => {
    for (const wrapper of wrappers.splice(0)) {
      wrapper.unmount();
    }
  });

  const mountWith = (reload: () => void) => {
    const Host = defineComponent({
      setup() {
        useReloadKeys(reload);
        return () => null;
      },
    });
    const wrapper = mount(Host, { attachTo: document.body });
    wrappers.push(wrapper);
  };
  const press = (init: KeyboardEventInit & { code: string }, target: EventTarget = window) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  it('reloads the page on Ctrl+R and on F5, and takes the browser`s own reload away', () => {
    const reload = vi.fn();
    mountWith(reload);

    expect(press({ code: 'KeyR', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(press({ code: 'F5' }).defaultPrevented).toBe(true);

    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('reloads from a text field too', () => {
    const reload = vi.fn();
    mountWith(reload);
    const field = document.createElement('textarea');
    document.body.append(field);

    press({ code: 'KeyR', ctrlKey: true }, field);

    expect(reload).toHaveBeenCalledTimes(1);
    field.remove();
  });

  it('ignores a held key, a key someone took and the other chords', () => {
    const reload = vi.fn();
    mountWith(reload);

    press({ code: 'F5', repeat: true });
    press({ code: 'KeyR' });
    press({ code: 'KeyR', ctrlKey: true, shiftKey: true });
    press({ code: 'F5', ctrlKey: true });
    const taker = (event: Event): void => {
      event.preventDefault();
    };
    document.body.addEventListener('keydown', taker);
    press({ code: 'F5' }, document.body);
    document.body.removeEventListener('keydown', taker);

    expect(reload).not.toHaveBeenCalled();
  });

  it('stops listening when the root goes', () => {
    const reload = vi.fn();
    mountWith(reload);
    wrappers.pop()?.unmount();

    press({ code: 'F5' });

    expect(reload).not.toHaveBeenCalled();
  });
});
