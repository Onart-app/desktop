import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts, toasts } from '../shared/ui/index.ts';
import { watchSaveFailures } from './save-watch.ts';

import type { ShellPushSource } from '../shared/lib/index.ts';

// a toast also enters the notifications store
beforeEach(() => {
  setActivePinia(createPinia());
});
afterEach(() => {
  clearToasts();
  Reflect.deleteProperty(window, 'onartShell');
});

/** A shell push the test fires by hand. */
const pushOf = () => {
  const listeners = new Set<() => void>();
  const source: ShellPushSource<void> = (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    source,
    fire: () => {
      for (const listener of listeners) listener();
    },
    listeners,
  };
};

describe('watchSaveFailures', () => {
  it('says once that the file was not saved, however many pushes come, and stops when told', () => {
    const { source, fire, listeners } = pushOf();
    const stop = watchSaveFailures(source);
    fire();
    fire();
    expect(toasts.map((toast) => toast.text)).toEqual([w().web.features.frameActions.saveFailed]);
    stop();
    expect(listeners.size).toBe(0);
  });

  it('says nothing in a browser, where the shell is absent', () => {
    const stop = watchSaveFailures();
    expect(() => {
      stop();
    }).not.toThrow();
    expect(toasts).toHaveLength(0);
  });

  it('listens to the shell’s bridge when there is one', () => {
    const { source, fire } = pushOf();
    Reflect.set(window, 'onartShell', {
      startDrag: () => Promise.resolve({ ok: true }),
      reveal: () => Promise.resolve({ ok: true }),
      pickFolder: () => Promise.resolve(null),
      onSaveFailed: source,
    });
    watchSaveFailures();
    fire();
    expect(toasts).toHaveLength(1);
  });
});
