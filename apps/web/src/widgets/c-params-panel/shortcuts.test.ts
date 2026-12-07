import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it } from 'vitest';

import { useKeysUsed } from '../../shared/lib/index.ts';
import { auditHandler, chordEvent } from '../../testing/shortcut-audit.ts';
import { notePanelKey, panelKey } from './panel-keys.ts';

import type { PanelKey } from './panel-keys.ts';

const word = (key: PanelKey | null): string | null =>
  key === null ? null : key.kind === 'profile' ? `profile:${String(key.index)}` : key.kind;

describe('the keys window’s marks for the panel keys', () => {
  it('marks a key used only where the panel acts on it: panelKey reads, notePanelKey marks', () => {
    localStorage.clear();
    setActivePinia(createPinia());
    const esc = chordEvent('Escape');
    const key = panelKey(esc);
    expect(key).toEqual({ kind: 'frame' });
    expect([...useKeysUsed().value]).toEqual([]);

    if (key !== null) {
      notePanelKey(esc, key);
    }
    expect([...useKeysUsed().value]).toEqual(['generate.back-to-frame']);
  });
});

describe('the parameters panel against the shortcuts list', () => {
  it('reads exactly the chords the list gives it, each to the action it names', () => {
    auditHandler('panel', (event) => word(panelKey(event)), {
      'Ctrl+Enter': 'generate',
      'Ctrl+NumpadEnter': 'generate',
      ...Object.fromEntries(
        Array.from({ length: 9 }, (_, i) => [`Alt+Digit${String(i + 1)}`, `profile:${String(i)}`]),
      ),
      'Ctrl+KeyS': 'save',
      'Ctrl+KeyK': 'correct',
      Escape: 'frame',
    });
  });
});
