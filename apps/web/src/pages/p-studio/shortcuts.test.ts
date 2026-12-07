import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it } from 'vitest';

import { useKeysUsed } from '../../shared/lib/index.ts';
import { auditHandler, chordEvent } from '../../testing/shortcut-audit.ts';
import { isPanelsToggle, isProjectFind, noteShellKey, zoneKey } from './shell-keys.ts';

describe('the studio page against the shortcuts list', () => {
  it('reads Ctrl+\\ for the projects panel, F6 and Shift+F6 for the zones, Ctrl+P for the project finder, and nothing else', () => {
    auditHandler(
      'shell',
      (event) => {
        if (isPanelsToggle(event)) {
          return 'panels';
        }
        if (isProjectFind(event)) {
          return 'find';
        }
        const zone = zoneKey(event);
        return zone === null ? null : `zones-${zone}`;
      },
      {
        'Ctrl+Backslash': 'panels',
        F6: 'zones-next',
        'Shift+F6': 'zones-prev',
        'Ctrl+KeyP': 'find',
      },
    );
  });

  it('marks a key used only where the page acts on it, never when it reads', () => {
    localStorage.clear();
    setActivePinia(createPinia());
    zoneKey(chordEvent('F6'));
    isPanelsToggle(chordEvent('Ctrl+Backslash'));
    isProjectFind(chordEvent('Ctrl+KeyP'));
    expect([...useKeysUsed().value]).toEqual([]);

    noteShellKey(chordEvent('Ctrl+KeyP'), 'find');
    expect([...useKeysUsed().value]).toEqual(['window.find-project']);
  });

  it('leaves F6 with Ctrl or Alt to the browser', () => {
    expect(zoneKey(chordEvent('Ctrl+F6'))).toBeNull();
    expect(zoneKey(chordEvent('Alt+F6'))).toBeNull();
  });
});
