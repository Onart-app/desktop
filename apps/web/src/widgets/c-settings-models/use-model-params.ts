import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import { useSettingActs, useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { ModelParamsPatch } from '@onart/contracts';

const t = () => w().web.widgets.cSettingsModels;

/** How the studio refused a `models.params` change: it judged the value (`invalid`), or the call failed some other way. */
export type ParamsRefusal = 'invalid' | 'failed';

/**
 * What the «Параметри» tab of a catalog card does: `commit(model, patch)` is ONE `settings.set({ models: { params: { [model]: patch } } })`
 * for the keys the patch names; the studio keeps only departures (a value equal to the recommended one, or `null`, removes it) and the change is live (the next
 * task, the panel's profiles and `models.list` follow: `settings.changed` makes them read again). It returns null when the change went through, else the kind
 * of refusal so the caller can put its control back; a refusal also toasts «Параметри не збережено» and reads the card again.
 */
export function useModelParams() {
  const { orpc } = useStudioApi();
  const acts = useSettingActs();
  const queryClient = useQueryClient();

  async function commit(model: string, patch: ModelParamsPatch): Promise<ParamsRefusal | null> {
    try {
      await acts.act({ models: { params: { [model]: patch } } }, t().paramsChanged);
      return null;
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
      showToast({ text: t().paramsNotSaved, failed: true });
      void queryClient.invalidateQueries({ queryKey: orpc.models.detail.key() });
      return code === 'INVALID_INPUT' ? 'invalid' : 'failed';
    }
  }

  return { commit };
}
