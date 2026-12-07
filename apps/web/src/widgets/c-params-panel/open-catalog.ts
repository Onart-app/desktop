import { nextTick } from 'vue';

import { useDiffusionView } from '../../entities/diffusion/index.ts';
import { useSettingsNav } from '../../features/settings-nav/index.ts';

/**
 * The way from the parameters panel to the «Моделі зображень» catalog (the «Модель» menu's «Знайти модель», and the press of «Згенерувати» on
 * a PC with no model): the section opens on the whole list with no card, so the model the user looks for is in sight.
 */
export function useOpenModelCatalog(): () => Promise<void> {
  const diffusionView = useDiffusionView();
  const settings = useSettingsNav();
  return async () => {
    diffusionView.showWhole();
    // a menu gives focus back to its cell right after its handler returns; settings records the opener when it opens, so wait
    await nextTick();
    settings.open('other', 'models');
  };
}
