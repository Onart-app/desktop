import { watch } from 'vue';

import { useSettings } from '../entities/settings/index.ts';
import { setSingleLetterKeys } from '../shared/lib/index.ts';

/**
 * Keeps the key table as strict as the setting says (`keys.singleLetter`; on until the settings arrive): the root calls it
 * once, next to `useActDepth`. A change reaches every handler and every keycap at once; it follows `settings.changed` like every other.
 */
export function useSingleLetterKeys(): void {
  const settings = useSettings();
  watch(
    () => settings.data.value?.keys?.singleLetter ?? true,
    (on) => {
      setSingleLetterKeys(on);
    },
    { immediate: true },
  );
}
