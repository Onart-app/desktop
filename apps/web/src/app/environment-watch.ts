import { w } from '../shared/i18n/index.ts';
import { watch } from 'vue';
import { useRoute } from 'vue-router';

import {
  engineEndedText,
  installFailed,
  useEnvironment,
  useWaitingStart,
  useWizardStore,
  wizardResumeStep,
  wizardSeen,
} from '../entities/environment/index.ts';
import { useSettings } from '../entities/settings/index.ts';
import { useSettingsNav } from '../features/settings-nav/index.ts';
import { engineMissing, isLoopbackHost, notify } from '../shared/lib/index.ts';
import { showToast } from '../shared/ui/index.ts';

import type { EnvironmentStatus } from '@onart/contracts';

/** The routes of the studio page once it has settled on a project (`/` is the transient that redirects to one). */
const SETTLED_STUDIO_ROUTES = new Set(['project', 'favorites', 'collection', 'trash']);

/** How an install that was running just ended, or null when it did not. */
function installEnded(
  before: EnvironmentStatus | undefined,
  now: EnvironmentStatus,
): 'installed' | 'failed' | null {
  if (before?.state !== 'installing') {
    return null;
  }
  return now.state === 'installed' || now.state === 'failed' ? now.state : null;
}

/**
 * What the app does about the engine environment by itself (the app root calls it once). The first studio load with
 * nothing installed (`not-installed` or `failed`) opens the first-run window on its first screen (never while the switch «Локальна генерація» is off: the decision waits for the settings), on the PC only (a
 * loopback host; the width does not decide), until it is dismissed or finished in this browser profile; a window closed for now (Esc, the backdrop) opens again on the screen it was on, whatever the engine. An install that
 * ends is a row in «Сповіщення» («Рушій встановлено: ComfyUI v0.44.2» or «Рушій оновлено: ComfyUI v0.40.0 → v0.44.2», or «Встановлення не вдалося» as a failure), whether or not the window or the
 * section «Локальний рушій» is on screen; while neither is, it is also a toast, each with «Показати», which opens that section (where a
 * failure is explained and the install repeated); on screen the state change itself is the feedback. It also starts the download or update
 * that was pressed while the other engine installed (`useEngineQueue`), once that run is over.
 */
export function useEnvironmentWatch(): void {
  const route = useRoute();
  const environment = useEnvironment();
  const wizard = useWizardStore();
  const nav = useSettingsNav();
  const settings = useSettings();
  let decided = false;

  /**
   * Decides once, when the status is known and the studio page has landed on its project (the `/` route redirects
   * there at once). A load that began elsewhere (settings, the kit) is no first studio load: nothing opens.
   */
  function decide(status: EnvironmentStatus, here: string): void {
    decided = true;
    // a window closed for now opens again on the screen it was on, whatever the engine; else a first start with no engine opens its first screen
    const resume = wizardResumeStep();
    if (
      (resume !== null ||
        (engineMissing(status) && settings.data.value?.engine?.local !== false)) &&
      !wizardSeen() &&
      isLoopbackHost(window.location.hostname) &&
      SETTLED_STUDIO_ROUTES.has(here) &&
      // a load that began on a settings link is no first studio load: the link wins
      typeof route.query.settings !== 'string'
    ) {
      wizard.show(resume ?? 'local');
    }
  }

  watch(
    [() => environment.data.value, () => route.name, () => settings.isPending.value],
    ([status, name, pending], [before]) => {
      if (status === undefined) {
        return;
      }
      if (!decided && !pending && typeof name === 'string' && name !== 'studio') {
        decide(status, name);
      }
      const ended = installEnded(before, status);
      if (ended !== null) {
        const text = engineEndedText(status) ?? installFailed();
        const show = (): void => {
          nav.open('other', 'engine');
        };
        notify({ text, tone: ended === 'installed' ? 'notice' : 'failed', action: show });
        if (route.query.settings !== 'engine' && !wizard.open) {
          showToast({ text, action: { label: w().common.show, run: show } });
        }
      }
    },
    { immediate: true },
  );

  // a download or an update pressed while the other engine installed starts when that run is over, on whichever screen he is
  useWaitingStart();
}
