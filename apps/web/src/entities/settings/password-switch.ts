import { computed } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { useSettings } from './queries.ts';

/**
 * The words for the password of other devices wherever it is named («Мережа», the top bar's QR popover): `title`, `field` (the label of the
 * field that holds it, stored or not), `description` (one honest line: it keeps neighbours out and the traffic goes encrypted) and `on` (the QR popover's line while it is on). Each is read from the tree when asked, so the table kept follows the language.
 */
export const PASSWORD_WORDS = {
  get title() {
    return w().web.entities.settings.password.title;
  },
  get field() {
    return w().web.entities.settings.password.field;
  },
  get description() {
    return w().web.entities.settings.password.description;
  },
  get on() {
    return w().web.entities.settings.password.on;
  },
};

/**
 * Whether the studio asks other devices for a password (`settings.get`'s `access.passwordOn`, the switch; an older studio
 * sends none, which reads as off). Read-only: «Мережа» writes it, the QR popover only says it.
 */
export function usePasswordOn() {
  const settings = useSettings();
  return computed(() => settings.data.value?.access?.passwordOn === true);
}

/**
 * Whether a password is stored (`access.passwordSet`), whatever the switch says: the password is kept while the switch is off.
 * The studio never sends the password back; this is all a window can know of it.
 */
export function usePasswordSet() {
  const settings = useSettings();
  return computed(() => settings.data.value?.access?.passwordSet === true);
}
