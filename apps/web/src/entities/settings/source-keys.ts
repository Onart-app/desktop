import { SOURCE_KEYS } from '@onart/contracts';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

import { useStudioApi } from '../../shared/api/index.ts';
import { errorReason } from '../../shared/lib/index.ts';
import { useSettings } from './queries.ts';

import type { SettingsSetInput, SourceKeyName } from '@onart/contracts';

/**
 * Where the keys page stands (UI state, remembered for the visit): open in place of «Хмарні моделі»'s groups or not, and the cell a «Додати ключ» asked for
 * (`focus`; `focusTick` counts the asks, so a second ask for the same cell focuses it again).
 */
export const useSourceKeysPage = defineStore('source-keys-page', () => {
  const open = ref(false);
  const focus = ref<SourceKeyName | null>(null);
  const focusTick = ref(0);

  /** Opens the page, at `name`'s cell when one is given. */
  function show(name?: SourceKeyName): void {
    open.value = true;
    focus.value = name ?? null;
    focusTick.value += 1;
  }

  /** Back to the rows. */
  function close(): void {
    open.value = false;
    focus.value = null;
  }

  return { open, focus, focusTick, show, close };
});

/**
 * Which keys of the sources are stored (`settings.get`'s `sourceKeys`; the text never comes back): the names in the order of `SOURCE_KEYS`, and
 * whether one is. A studio that predates the keys reads as none stored.
 */
export function useStoredKeys() {
  const settings = useSettings();
  const stored = computed<SourceKeyName[]>(() =>
    SOURCE_KEYS.filter((name) => settings.data.value?.sourceKeys?.[`${name}Set`] === true),
  );
  return { settings, stored, isSet: (name: SourceKeyName): boolean => stored.value.includes(name) };
}

/** How a key write ended: stored (or forgotten), refused by its source (the studio asked it first), or not saved. */
export type KeyWriteOutcome = 'stored' | 'refused' | 'failed';

/**
 * Sends one `settings.set` that holds a secret through the raw client (never a mutation: its variables would keep the typed key in the query
 * cache). The view follows `settings.changed`, never the answer; a refusal by the key's host is `refused`, the caller words it.
 */
export function useSecretWrite() {
  const { client } = useStudioApi();
  return async (patch: SettingsSetInput): Promise<KeyWriteOutcome> => {
    try {
      await client.settings.set(patch);
      return 'stored';
    } catch (error) {
      // the caller words it; the typed text is never logged
      return errorReason(error) === 'refused' ? 'refused' : 'failed';
    }
  };
}

/** Stores or forgets one source's key: one `settings.set` with only that key. */
export function useKeyWrite() {
  const write = useSecretWrite();
  return (name: SourceKeyName, text: string): Promise<KeyWriteOutcome> =>
    write({ sourceKeys: { [name]: text } });
}
