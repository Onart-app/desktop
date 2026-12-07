import { computed } from 'vue';

import { useSettings } from '../../../entities/settings/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { useSettingActs } from '../../../shared/api/index.ts';
import { showToast } from '../../../shared/ui/index.ts';

import type { TrashAfterDays } from '@onart/contracts';

/** The word of «Ніколи» in the segmented well's values (the setting holds `null`). */
const NEVER = 'never';

/**
 * The period after which the trashes empty themselves (`settings.storage.trashAfterDays`, `null` = never) as the segmented well's value, and the pick: ONE `settings.set` through the action
 * history, so «Скасувати» of its row puts the old period back. The view follows `settings.changed`; a refusal says «Не збережено» and the well keeps the stored value.
 */
export function usePeriod() {
  const settings = useSettings();
  const { act } = useSettingActs();

  const value = computed(() => {
    const days = settings.data.value?.storage?.trashAfterDays ?? null;
    return days === null ? NEVER : String(days);
  });

  async function pick(chosen: string): Promise<void> {
    if (chosen === value.value) {
      return;
    }
    const days = chosen === NEVER ? null : (Number(chosen) as TrashAfterDays);
    try {
      await act({ storage: { trashAfterDays: days } }, w().web.widgets.cSettingsDisk.period.title);
    } catch {
      showToast({ text: w().web.widgets.cSettingsDisk.notSaved, failed: true });
    }
  }

  return { value, pick };
}
