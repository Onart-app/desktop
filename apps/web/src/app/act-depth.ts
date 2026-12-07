import { HISTORY_DEPTH } from '@onart/contracts';
import { watch } from 'vue';

import { useSettings } from '../entities/settings/index.ts';
import { useActStore } from '../shared/lib/index.ts';

/**
 * Keeps the action history as deep as the setting says (`history.depth`; the default until the settings arrive): the root
 * calls it once, next to `useActKeys`. A lowered depth drops the oldest rows at once and silently; the setting follows
 * `settings.changed` like every other.
 */
export function useActDepth(): void {
  const settings = useSettings();
  const acts = useActStore();
  watch(
    () => settings.data.value?.history?.depth ?? HISTORY_DEPTH.default,
    (depth) => {
      acts.setDepth(depth);
    },
    { immediate: true },
  );
}
