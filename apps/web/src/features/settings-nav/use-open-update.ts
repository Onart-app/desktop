import { nextTick } from 'vue';

import { useUpdateRowAsk } from '../../entities/update/index.ts';
import { useSettingsNav } from './settings-nav.ts';

/**
 * The way from the top bar's update button to the Onart block of «Застосунок»: the section opens and the block scrolls into view.
 * Call it in `setup`.
 */
export function useOpenUpdate(): () => Promise<void> {
  const row = useUpdateRowAsk();
  const settings = useSettingsNav();
  return async () => {
    row.ask();
    // a press hands focus back to its opener right after its handler returns; settings records the opener when it opens, so wait
    await nextTick();
    settings.open('other', 'app');
  };
}
