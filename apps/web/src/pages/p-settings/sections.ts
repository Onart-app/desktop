import { CLOUD_SECTION, LOCAL_SECTION } from '../../entities/local-models/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { appShellBridge } from '../../shared/lib/index.ts';
import { CSettingsAgent } from '../../widgets/c-settings-agent/index.ts';
import { CSettingsCredits } from '../../widgets/c-settings-credits/index.ts';
import { CSettingsDisk } from '../../widgets/c-settings-disk/index.ts';
import { CSettingsNetwork } from '../../widgets/c-settings-network/index.ts';
import { CSettingsPrompts } from '../../widgets/c-settings-prompts/index.ts';
import CAppSection from './c-app-section/index.vue';
import CCloudSection from './c-cloud-section/index.vue';
import CEngineSection from './c-engine-section/index.vue';
import CLocalModelsSection from './c-local-models-section/index.vue';

import type { IconName } from '../../shared/ui/index.ts';
import type { RemoteRight } from '@onart/contracts';
import type { Component } from 'vue';

/** One section of the settings page: a row in the list and the widget that fills the body. */
export interface SettingsSection {
  /** The route's `:section`. */
  id: string;
  /** The row's label and the section's title. */
  label: string;
  icon: IconName;
  /** `widgets/c-settings-<id>` (or, for «Застосунок» and «Хмарні моделі», the page's own `c-app-section` and `c-cloud-section` assembled from several widgets): everything below the title. */
  widget: Component;
  /** Left out of the list and the routes while the section has no owner or does not apply (its link redirects). */
  hidden?: true;
  /**
   * The right that lets another device change this section: the head's lock then says the right is off, and goes away while it is on. A section with none stays this PC's
   * (the lock says «Лише з ПК»).
   */
  gate?: RemoteRight;
  /** Exists only inside the Electron shell (its bridge is present): a browser tab and the phone do not list it and its link redirects. */
  shell?: true;
  /** Stands in the list's foot under a hairline (on the phone: the list's last row). */
  foot?: true;
}

/**
 * The sections in the order the list draws them: Застосунок, Мережа, Агент, Промти, Локальний рушій, Локальні моделі, Дисковий простір (what takes the disk and what to free), Хмарні моделі, and Подяки in the foot. «Застосунок» is first on
 * every device and holds the program's own preferences and every folder («Теки»); «Подяки» (the projects Onart stands on and the licences of what it
 * ships) is the foot on every device; «Локальний рушій» the engine's state and what governs how its parts load and start; «Локальні моделі» every catalog of the models kept on this PC, the type chosen in
 * its head; «Хмарні моделі» the servers' models. The ids of the four catalogs that were sections of their own (`models`, `loras`, `llm`, `helpers`) are aliases that open «Локальні моделі» at that type
 * (`sectionTarget`); an old link to the former «Оточення» or «Теки» is unknown and goes to the first section. A later section adds one row here and its own `widgets/c-settings-<id>`, and may start `hidden` until it has an owner.
 */
export const SECTIONS: readonly SettingsSection[] = [
  {
    id: 'app',
    get label() {
      return w().web.pages.pSettings.sections.app;
    },
    icon: 'desktop',
    widget: CAppSection,
  },
  {
    id: 'network',
    get label() {
      return w().web.pages.pSettings.sections.network;
    },
    icon: 'network',
    widget: CSettingsNetwork,
  },
  {
    id: 'agent',
    get label() {
      return w().web.entities.frame.agent;
    },
    icon: 'terminal',
    widget: CSettingsAgent,
    gate: 'settings',
  },
  {
    id: 'prompts',
    get label() {
      return w().web.pages.pSettings.sections.prompts;
    },
    icon: 'prompts-compare',
    widget: CSettingsPrompts,
    gate: 'settings',
  },
  {
    id: 'engine',
    get label() {
      return w().common.sectionEngine;
    },
    icon: 'server',
    widget: CEngineSection,
    gate: 'settings',
  },
  {
    id: LOCAL_SECTION,
    get label() {
      return w().common.sectionLocalModels;
    },
    icon: 'local-models',
    widget: CLocalModelsSection,
    gate: 'models',
  },
  {
    id: 'disk',
    get label() {
      return w().web.pages.pSettings.sections.disk;
    },
    icon: 'on-disk',
    widget: CSettingsDisk,
    gate: 'settings',
  },
  {
    id: CLOUD_SECTION,
    get label() {
      return w().common.sectionCloudModels;
    },
    icon: 'cloud-models',
    widget: CCloudSection,
    gate: 'settings',
  },
  {
    id: 'credits',
    get label() {
      return w().web.pages.pSettings.sections.credits;
    },
    icon: 'credits',
    widget: CSettingsCredits,
    foot: true,
  },
];

/**
 * The sections the page shows: the given ones (all by default) without the hidden, and without the app-only ones unless
 * `inShell` (by default whether the shell's bridge with the program's settings is present, read now).
 */
export function visibleSections(
  sections: readonly SettingsSection[] = SECTIONS,
  inShell: boolean = appShellBridge() !== undefined,
): SettingsSection[] {
  return sections.filter(
    (section) => section.hidden !== true && (inShell || section.shell !== true),
  );
}
