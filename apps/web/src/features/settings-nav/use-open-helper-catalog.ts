import { nextTick } from 'vue';

import { useHelperView } from '../../entities/helpers/index.ts';
import { useLocalTypeStore } from '../../entities/local-models/index.ts';
import { useSettingsNav } from './settings-nav.ts';

import type { HelperKind } from '@onart/contracts';

/**
 * The way from a model cell's menu or a disabled frame act to the «Допоміжні моделі» catalog (the cell's and the row's «Знайти в каталозі»):
 * the section opens on the list of `kind` with no card, so the model he looks for is in sight. Call it in `setup`.
 */
export function useOpenHelperCatalog(): (kind: HelperKind) => Promise<void> {
  const view = useHelperView();
  const types = useLocalTypeStore();
  const settings = useSettingsNav();
  return async (kind) => {
    types.pick(kind);
    view.card = null;
    // a menu gives focus back to its opener right after its handler returns; settings records the opener when it opens, so wait
    await nextTick();
    settings.open('other', 'helpers');
  };
}
