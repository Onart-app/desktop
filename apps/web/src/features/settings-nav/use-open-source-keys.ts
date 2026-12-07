import { nextTick } from 'vue';

import { CLOUD_SECTION } from '../../entities/local-models/index.ts';
import { useSourceKeysPage } from '../../entities/settings/index.ts';
import { useSettingsNav } from './settings-nav.ts';

import type { SourceKeyName } from '@onart/contracts';

/**
 * The way from a catalog page's «Додати ключ» to the keys page of «Хмарні моделі»: the page opens at the cell of `name`, so the key the download
 * needs is the field in sight. Call it in `setup`.
 */
export function useOpenSourceKeys(): (name: SourceKeyName) => Promise<void> {
  const page = useSourceKeysPage();
  const settings = useSettingsNav();
  return async (name) => {
    page.show(name);
    // a press hands focus back to its opener right after its handler returns; settings records the opener when it opens, so wait
    await nextTick();
    settings.open('other', CLOUD_SECTION);
  };
}
