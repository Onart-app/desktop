import { describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

import { useMemoryWindowStore } from '../entities/memory/index.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { until } from '../testing/until.ts';
import { need } from './gallery-harness.ts';
import { installMemoryHooks, openScene, openWindow } from './memory-harness.ts';
import { ctrlComma, find, setWidth } from './settings-harness.ts';

installMemoryHooks();

describe('the settings window is the one layer over the top bar', () => {
  it('closes the memory window when it opens', async () => {
    setWidth(1440);
    const m = await openScene(makeQueueScene());
    await openWindow(m.root);

    ctrlComma();
    await until(() => {
      expect(find('[data-settings-modal]')).not.toBeNull();
      expect(find('[data-testid="memory-popover"]')).toBeNull();
    });
  });

  it('closes the shortcuts sheet when settings open over it', async () => {
    setWidth(1440);
    const m = await openScene(makeQueueScene());
    need(m.root, '[data-testid="shortcuts-trigger"]').click();
    await until(() => {
      expect(find('[data-testid="shortcuts-sheet"]')).not.toBeNull();
    });

    ctrlComma();
    await until(() => {
      expect(find('[data-settings-modal]')).not.toBeNull();
      expect(find('[data-testid="shortcuts-sheet"]')).toBeNull();
    });
  });
});

describe('the memory window store under a modal', () => {
  it('opens nothing while blocked, and hide closes it', () => {
    setActivePinia(createPinia());
    const store = useMemoryWindowStore();
    store.blocked = true;
    store.show();
    expect(store.open).toBe(false);
    store.blocked = false;
    store.show();
    expect(store.open).toBe(true);
    store.hide();
    expect(store.open).toBe(false);
  });
});
