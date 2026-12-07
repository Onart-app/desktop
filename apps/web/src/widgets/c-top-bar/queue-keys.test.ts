import { describe, expect, it } from 'vitest';

import { hostOf } from '../../testing/dom-fixture.ts';
import { popoverKey, queueKey } from './queue-keys.ts';

const press = (init: Partial<Parameters<typeof queueKey>[0]> = {}) => ({
  code: 'KeyQ',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  defaultPrevented: false,
  ...init,
});

describe('queueKey', () => {
  it('maps Alt+Q to opening the popover from a text field too', () => {
    expect(queueKey(press({ altKey: true }), null)).toBe('open');
    expect(queueKey(press({ altKey: true }), document.createElement('textarea'))).toBe('open');
  });

  it('keeps Alt+Q out of a menu, a confirm and the settings modal, a field inside them included', () => {
    const host = hostOf(
      '<div role="menu"><button></button></div><div role="alertdialog"><button></button></div><div role="dialog"><input /></div>',
    );
    for (const target of host.querySelectorAll('button, input')) {
      expect(queueKey(press({ altKey: true }), target)).toBeNull();
    }
  });

  it('maps Q to the popover and Shift+Q to the pause, by the physical key', () => {
    expect(queueKey(press(), null)).toBe('toggle');
    expect(queueKey(press({ shiftKey: true }), null)).toBe('pause');
    expect(queueKey(press({ code: 'KeyW' }), null)).toBeNull();
  });

  it('leaves chords with Ctrl, Cmd or Alt, and presses somebody already handled', () => {
    expect(queueKey(press({ ctrlKey: true }), null)).toBeNull();
    expect(queueKey(press({ metaKey: true }), null)).toBeNull();
    expect(queueKey(press({ altKey: true, ctrlKey: true }), null)).toBeNull();
    expect(queueKey(press({ altKey: true, shiftKey: true }), null)).toBeNull();
    expect(queueKey(press({ defaultPrevented: true }), null)).toBeNull();
    expect(queueKey(press({ altKey: true, defaultPrevented: true }), null)).toBeNull();
  });

  it('leaves a press aimed at a field, a menu or a dialog', () => {
    const inside = (html: string): Element => {
      const host = hostOf(html);
      return host.firstElementChild?.firstElementChild ?? host;
    };
    expect(queueKey(press(), document.createElement('input'))).toBeNull();
    expect(queueKey(press(), document.createElement('textarea'))).toBeNull();
    expect(queueKey(press(), inside('<div role="dialog"><button></button></div>'))).toBeNull();
    expect(queueKey(press(), inside('<div role="menu"><button></button></div>'))).toBeNull();
    expect(queueKey(press(), document.createElement('button'))).toBe('toggle');
  });
});

describe('popoverKey', () => {
  const key = (init: Partial<Parameters<typeof popoverKey>[0]> = {}) => popoverKey(press(init));

  it('reads Q as close, Shift+Q as pause and Shift+Del as clear, by the physical key', () => {
    expect(key()).toBe('close');
    expect(key({ shiftKey: true })).toBe('pause');
    expect(key({ code: 'Delete', shiftKey: true })).toBe('clear');
  });

  it('leaves a plain Del (it takes off the focused row), other keys, other modifiers and a held key', () => {
    expect(key({ code: 'Delete' })).toBeNull();
    expect(key({ code: 'KeyW' })).toBeNull();
    expect(key({ ctrlKey: true })).toBeNull();
    expect(key({ altKey: true })).toBeNull();
    expect(key({ metaKey: true, code: 'Delete', shiftKey: true })).toBeNull();
    expect(popoverKey({ ...press(), repeat: true })).toBeNull();
  });
});
