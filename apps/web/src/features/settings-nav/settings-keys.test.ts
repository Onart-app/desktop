import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { useKeysUsed } from '../../shared/lib/index.ts';
import { auditHandler, chordEvent } from '../../testing/shortcut-audit.ts';
import { noteSettingsKey, settingsKey } from './settings-keys.ts';

describe('the settings keys against the shortcuts list', () => {
  it('reads Ctrl+, and, while the page is open, Esc and Ctrl+S, and nothing else', () => {
    auditHandler('settings', (event) => settingsKey(event, true), {
      'Ctrl+Comma': 'toggle',
      Escape: 'close',
      'Ctrl+KeyS': 'block',
    });
  });

  it('reads only Ctrl+, while the page is closed', () => {
    expect(settingsKey(chordEvent('Ctrl+Comma'), false)).toBe('toggle');
    expect(settingsKey(chordEvent('Escape'), false)).toBeNull();
    expect(
      settingsKey(chordEvent('Ctrl+KeyS'), false),
      'the panel saves a prompt there',
    ).toBeNull();
  });
});

describe('the keys window’s marks for the settings keys', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('marks nothing for a read: a closed page’s Esc, or Ctrl+S kept from the browser under the keys window', () => {
    settingsKey(chordEvent('Escape'), false);
    settingsKey(chordEvent('Ctrl+KeyS'), true);
    settingsKey(chordEvent('Ctrl+Comma'), true);
    expect([...useKeysUsed().value]).toEqual([]);
  });

  it('marks the row of the key the handler acts on, and none for a block', () => {
    const toggle = chordEvent('Ctrl+Comma');
    noteSettingsKey(toggle, 'toggle');
    noteSettingsKey(chordEvent('Escape'), 'close');
    noteSettingsKey(chordEvent('Ctrl+KeyS'), 'block');
    expect([...useKeysUsed().value].toSorted()).toEqual([
      'window.settings',
      'window.settings-close',
    ]);
  });
});

describe('settingsKey', () => {
  it('takes the physical comma key, so the Ukrainian layout works', () => {
    const ukrainian = new KeyboardEvent('keydown', { code: 'Comma', key: 'б', ctrlKey: true });
    expect(settingsKey(ukrainian, false)).toBe('toggle');
  });

  it('leaves a press that something else took (a field reverting its draft) alone', () => {
    const press = chordEvent('Escape');
    press.preventDefault();
    expect(settingsKey(press, true)).toBeNull();
  });

  it('does nothing twice for a held key', () => {
    const held = new KeyboardEvent('keydown', {
      code: 'Comma',
      key: ',',
      ctrlKey: true,
      repeat: true,
    });
    expect(settingsKey(held, true)).toBeNull();
  });

  it('refuses a stray Shift, Alt or Cmd', () => {
    for (const mods of ['Shift+', 'Alt+', 'Ctrl+Shift+', 'Ctrl+Alt+']) {
      expect(settingsKey(chordEvent(`${mods}Comma`), true), mods).toBeNull();
    }
    expect(settingsKey(chordEvent('Shift+Escape'), true)).toBeNull();
    const cmd = new KeyboardEvent('keydown', {
      code: 'Comma',
      key: ',',
      ctrlKey: true,
      metaKey: true,
    });
    expect(settingsKey(cmd, true)).toBeNull();
  });
});
