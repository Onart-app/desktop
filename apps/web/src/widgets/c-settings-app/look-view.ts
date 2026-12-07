import { w } from '../../shared/i18n/index.ts';

import { spokenLanguage } from '../../shared/lib/index.ts';

import type { LookState } from '../../shared/lib/index.ts';
import type { MenuItem } from '../../shared/ui/index.ts';

/** The two rows of the device's look, as the selects draw them: their label, the entries and the value now. */
export interface LookRow {
  readonly label: string;
  readonly entries: readonly MenuItem[];
  readonly value: string;
}

/** The language row: «Як у системі (Українська)» (the bracket names what the device's list resolves to now), «Українська», «English». */
export function languageRow(state: LookState): LookRow {
  const text = w().web.widgets.cSettingsApp.look.language;
  return {
    label: text.label,
    entries: [
      {
        value: 'system',
        label: text.system(text[spokenLanguage({ ...state.look, language: 'system' }, state.tags)]),
      },
      { value: 'uk', label: text.uk },
      { value: 'en', label: text.en },
    ],
    value: state.look.language,
  };
}

/** The theme row: «Як у системі (Темна)» (the bracket follows the device's theme live), «Темна», «Світла». */
export function themeRow(state: LookState): LookRow {
  const text = w().web.widgets.cSettingsApp.look.theme;
  return {
    label: text.label,
    entries: [
      { value: 'system', label: text.system(state.dark ? text.dark : text.light) },
      { value: 'dark', label: text.dark },
      { value: 'light', label: text.light },
    ],
    value: state.look.theme,
  };
}
