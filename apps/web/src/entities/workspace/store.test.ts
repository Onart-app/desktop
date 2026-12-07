import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useWorkspaceStore } from './store.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('the device last workspace', () => {
  it('is read from the earlier visit and written when another is shown', () => {
    localStorage.setItem('onart.workspace', 'wsp_0000000002');

    const store = useWorkspaceStore();
    expect(store.lastId).toBe('wsp_0000000002');

    store.remember('wsp_0000000003');
    expect(localStorage.getItem('onart.workspace')).toBe('wsp_0000000003');
  });

  it('works without storage: nothing is remembered, nothing throws', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });

    const store = useWorkspaceStore();
    expect(store.lastId).toBeNull();

    store.remember('wsp_0000000003');
    expect(store.lastId).toBe('wsp_0000000003');
  });
});

describe('the request to open a new workspace’s settings', () => {
  it('is taken once, by the panel of that workspace only', () => {
    const store = useWorkspaceStore();

    store.askSettings('wsp_0000000004');

    expect(store.takeSettings('wsp_0000000003')).toBe(false);
    expect(store.takeSettings('wsp_0000000004')).toBe(true);
    expect(store.takeSettings('wsp_0000000004')).toBe(false);
  });

  it('keeps the workspace chosen in the keep dialog apart from the one the device shows', () => {
    const store = useWorkspaceStore();
    store.remember('wsp_0000000002');

    store.keptId = 'wsp_0000000005';

    expect(store.lastId).toBe('wsp_0000000002');
    expect(store.keptId).toBe('wsp_0000000005');
  });
});
