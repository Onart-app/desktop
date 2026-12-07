import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';

import { w } from '../shared/i18n/index.ts';
import { recordAct, useActStore } from '../shared/lib/index.ts';
import { clearToasts, toasts } from '../shared/ui/index.ts';
import { hostOf } from '../testing/dom-fixture.ts';
import { auditHandler, chordEvent } from '../testing/shortcut-audit.ts';
import { until } from '../testing/until.ts';
import { actKey, useActKeys } from './act-keys.ts';

describe('the action keys against the shortcuts list', () => {
  it('read exactly Ctrl+Z for undo, Ctrl+Shift+Z and Ctrl+Y for redo, and nothing else', () => {
    auditHandler('act', (event) => actKey(event, null, document.createElement('div')), {
      'Ctrl+KeyZ': 'undo',
      'Ctrl+Shift+KeyZ': 'redo',
      'Ctrl+KeyY': 'redo',
    });
  });
});

describe('who owns the key', () => {
  const within = (html: string, selector: string): Element => {
    const found = hostOf(html).querySelector(selector);
    if (found === null) {
      throw new Error(`nothing matches ${selector}`);
    }
    return found;
  };
  const empty = document.createElement('div');

  it('leaves the key to a text field, a select and a contenteditable', () => {
    const press = chordEvent('Ctrl+KeyZ');
    expect(actKey(press, within('<input />', 'input'), empty)).toBeNull();
    expect(actKey(press, within('<textarea></textarea>', 'textarea'), empty)).toBeNull();
    expect(actKey(press, within('<select></select>', 'select'), empty)).toBeNull();
    expect(actKey(press, within('<div contenteditable="true"></div>', 'div'), empty)).toBeNull();
    expect(actKey(press, within('<button></button>', 'button'), empty)).toBe('undo');
  });

  it('leaves the key to an open menu and to a question, wherever the focus is', () => {
    const press = chordEvent('Ctrl+KeyZ');
    expect(actKey(press, within('<div role="menu"><b></b></div>', 'b'), empty)).toBeNull();
    expect(actKey(press, within('<div role="alertdialog"><b></b></div>', 'b'), empty)).toBeNull();
    const menuPage = hostOf('<button></button><div role="menu"></div>');
    expect(actKey(press, menuPage.querySelector('button'), menuPage)).toBeNull();
    const askPage = hostOf('<button></button><div role="alertdialog"></div>');
    expect(actKey(press, askPage.querySelector('button'), askPage)).toBeNull();
  });

  it('keeps working inside a popover and the settings window (dialogs), but not for a held or taken key', () => {
    expect(
      actKey(chordEvent('Ctrl+Shift+KeyZ'), within('<div role="dialog"><b></b></div>', 'b'), empty),
    ).toBe('redo');
    const held = new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, repeat: true });
    expect(actKey(held, null, empty)).toBeNull();
    const taken = chordEvent('Ctrl+KeyZ');
    taken.preventDefault();
    expect(actKey(taken, null, empty)).toBeNull();
  });
});

describe('useActKeys', () => {
  const wrappers: ReturnType<typeof mount>[] = [];
  beforeEach(() => {
    setActivePinia(createPinia());
  });
  afterEach(() => {
    for (const wrapper of wrappers.splice(0)) {
      wrapper.unmount();
    }
    clearToasts();
  });
  const mountKeys = (): void => {
    const Host = defineComponent({
      setup() {
        useActKeys();
        return () => null;
      },
    });
    wrappers.push(mount(Host, { attachTo: document.body }));
  };

  it('undoes the last act on Ctrl+Z, brings it back on Ctrl+Y, and says so in a toast', async () => {
    mountKeys();
    const undo = vi.fn();
    const redo = vi.fn();
    const label = 'Frame in the trash';
    recordAct({ mark: 'setting', label, undo, redo });
    const press = chordEvent('Ctrl+KeyZ');
    window.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    await until(() => {
      expect(undo).toHaveBeenCalledTimes(1);
      expect(toasts.map((toast) => toast.text)).toEqual([w().web.shared.ui.toast.undone(label)]);
    });
    window.dispatchEvent(chordEvent('Ctrl+KeyY'));
    await until(() => {
      expect(redo).toHaveBeenCalledTimes(1);
      expect(useActStore().rows[0]?.state).toBe('done');
      // one press toast stands, in place of the first: the act's own label with the button that matches the row
      expect(toasts.map((toast) => toast.text)).toEqual([label]);
      expect(toasts[0]?.action?.label).toBe(w().common.undo);
    });
  });

  it('says there is nothing to undo on an empty history, and ignores a field', async () => {
    mountKeys();
    const field = document.createElement('input');
    document.body.append(field);
    field.dispatchEvent(chordEvent('Ctrl+KeyZ'));
    expect(toasts).toHaveLength(0);
    window.dispatchEvent(chordEvent('Ctrl+KeyZ'));
    await until(() => {
      expect(toasts.map((toast) => toast.text)).toEqual([w().web.shared.ui.toast.nothingToUndo]);
    });
    field.remove();
  });
});
