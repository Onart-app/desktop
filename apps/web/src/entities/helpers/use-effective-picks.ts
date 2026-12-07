import { computed } from 'vue';

import { effectivePicks } from './cell-view.ts';
import { useHelperChoices } from './queries.ts';

import type { HelpersSettings } from '@onart/contracts';

/**
 * The `helpers` picks as the cells and the frame acts read them (`effectivePicks`): a ×1 model an older pick names as the upscaler is the
 * restorer's pick, and the upscaler's falls back to its default. `stored` is the settings' `helpers` section. Reads queries, so a
 * computed over it follows them. Call it in `setup`.
 */
export function useEffectivePicks(stored: () => HelpersSettings | undefined) {
  const restorers = useHelperChoices('restorer');
  return computed(() => effectivePicks(stored(), restorers.data.value?.items));
}
