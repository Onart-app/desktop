import { describe, expect, it } from 'vitest';

import { SHORTCUTS } from '../../shared/lib/index.ts';
import { hostOf } from '../../testing/dom-fixture.ts';
import { auditHandler, chordEvent } from '../../testing/shortcut-audit.ts';
import { memoryKey, memoryPopoverKey } from './c-memory-status/memory-keys.ts';
import { historyOpenKey } from './history-keys.ts';
import { downloadsOpenKey, queueKey } from './queue-keys.ts';
import { isSheetChord, passesFromKeysWindow, sheetKey } from './sheet-keys.ts';

describe('the top bar against the shortcuts list', () => {
  it('reads Q, Shift+Q and Alt+Q for the queue, and nothing else', () => {
    auditHandler('queue', (event) => queueKey(event, null), {
      KeyQ: 'toggle',
      'Shift+KeyQ': 'pause',
      'Alt+KeyQ': 'open',
    });
  });

  it('reads G and Alt+G for the memory window, its own keys inside it, and nothing else', () => {
    auditHandler('memory', (event) => memoryKey(event, null), {
      KeyG: 'toggle',
      'Alt+KeyG': 'open',
    });
    // inside the window (the local chords of the group): each listed chord is read, with a modifier or a held key none is
    const local = SHORTCUTS.filter((row) => row.group === 'memory').flatMap((row) => [
      ...(row.chords.local ?? []),
      ...(row.chords['memory-list'] ?? []),
    ]);
    expect([...local].sort()).toEqual(
      ['ArrowDown', 'ArrowUp', 'End', 'Enter', 'Home', 'KeyG', 'Shift+KeyL'].sort(),
    );
    for (const chord of local) {
      expect(memoryPopoverKey(chordEvent(chord), document.body), chord).not.toBeNull();
    }
    for (const chord of [
      'KeyL',
      'Ctrl+KeyL',
      'Alt+KeyL',
      'Shift+KeyG',
      'Shift+ArrowDown',
      'KeyW',
    ]) {
      expect(memoryPopoverKey(chordEvent(chord)), chord).toBeNull();
    }
    expect(
      memoryPopoverKey(
        new KeyboardEvent('keydown', { code: 'KeyL', shiftKey: true, repeat: true }),
      ),
    ).toBeNull();
  });

  it('reads H for the history list, and nothing else', () => {
    auditHandler('history', (event) => (historyOpenKey(event, null) ? 'open' : null), {
      KeyH: 'open',
    });
  });

  it('reads J for the downloads list, and nothing else', () => {
    auditHandler('downloads', (event) => (downloadsOpenKey(event, null) ? 'open' : null), {
      KeyJ: 'open',
    });
  });

  it('reads «?» for the sheet, and nothing else', () => {
    auditHandler('sheet', (event) => (sheetKey(event, null) ? 'sheet' : null), {
      'Shift+Slash': 'sheet',
    });
  });
});

describe('sheetKey', () => {
  it('takes «?» as the character too (the Ukrainian layout types it on Shift+7)', () => {
    const typed = new KeyboardEvent('keydown', { code: 'Digit7', key: '?', shiftKey: true });
    expect(isSheetChord(typed)).toBe(true);
  });

  it('leaves «?» to a field, a menu and a dialog, and to a handler that already took it', () => {
    const host = hostOf('<textarea></textarea><div role="dialog"><b></b></div>');
    const press = chordEvent('Shift+Slash');
    expect(sheetKey(press, host.querySelector('textarea'))).toBe(false);
    expect(sheetKey(press, host.querySelector('b'))).toBe(false);
    expect(sheetKey(press, document.body)).toBe(true);
    press.preventDefault();
    expect(sheetKey(press, document.body)).toBe(false);
  });
});

describe('passesFromKeysWindow', () => {
  it('passes «?», the action history, the reload, Ctrl+, and Ctrl+S, and nothing else', () => {
    const passed = [
      'Shift+Slash',
      'Ctrl+KeyZ',
      'Ctrl+Shift+KeyZ',
      'Ctrl+KeyY',
      'Ctrl+KeyR',
      'F5',
      'Ctrl+Comma',
      'Ctrl+KeyS',
    ];
    for (const chord of passed) {
      expect(passesFromKeysWindow(chordEvent(chord)), chord).toBe(true);
    }
    // Esc is the window's own (it closes), the rest are the page behind: the gallery, the viewer, the panel, the bar
    const stopped = [
      'Escape',
      'KeyQ',
      'KeyG',
      'KeyH',
      'KeyJ',
      'Space',
      'ArrowLeft',
      'Delete',
      'Ctrl+Enter',
      'Ctrl+KeyP',
      'Ctrl+Backslash',
      'F6',
      'Ctrl+Shift+KeyR',
      'Ctrl+KeyA',
    ];
    for (const chord of stopped) {
      expect(passesFromKeysWindow(chordEvent(chord)), chord).toBe(false);
    }
  });
});
