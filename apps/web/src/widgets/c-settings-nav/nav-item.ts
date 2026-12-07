import type { IconName } from '../../shared/ui/index.ts';

/** One row of the settings page's section list. */
export interface SettingsNavItem {
  id: string;
  label: string;
  icon: IconName;
  /** Stands in the foot under a hairline (on the phone: the last row of the list). */
  foot?: true | undefined;
}
