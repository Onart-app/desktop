import { defineStore } from 'pinia';
import { reactive } from 'vue';

/**
 * The one owner of the «Лише встановлені» toggles of every catalog: off at the app's start, kept while the settings stay open,
 * turned off by `reset` when they close. It is never written to the browser's storage.
 */
export const useCatalogToggles = defineStore('catalog-toggles', () => {
  const installed = reactive<Record<string, boolean>>({});

  /** Whether the catalog saved under `key` has the toggle on. */
  const isOn = (key: string): boolean => installed[key] === true;

  /** Turns the toggle of the catalog saved under `key` on or off. */
  function set(key: string, on: boolean): void {
    installed[key] = on;
  }

  /** Turns every catalog's toggle off. */
  function reset(): void {
    for (const key of Object.keys(installed)) {
      installed[key] = false;
    }
  }

  return { isOn, set, reset };
});
