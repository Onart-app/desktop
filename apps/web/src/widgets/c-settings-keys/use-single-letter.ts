import { computed } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { useSettings, useSettingSwitch } from '../../entities/settings/index.ts';
import { useSettingActs } from '../../shared/api/index.ts';

/**
 * The state of the «Клавіші однією літерою» switch: `on` follows the stored setting `keys.singleLetter` (on until the
 * settings arrive), a pick is ONE `settings.set` with that key and records a row of the action history. A refusal puts the switch back and
 * says «Не збережено»; the key table itself follows the setting in the app's root (`app/single-letter-keys.ts`).
 */
export function useSingleLetter() {
  const settings = useSettings();
  const acts = useSettingActs();
  const stored = computed(() => settings.data.value?.keys?.singleLetter ?? true);
  const { on, pickSwitch } = useSettingSwitch(stored, (next) =>
    acts.act(
      { keys: { singleLetter: next } },
      next ? w().web.widgets.cSettingsKeys.turnedOn : w().web.widgets.cSettingsKeys.turnedOff,
    ),
  );
  return { settings, on, pickSwitch };
}
