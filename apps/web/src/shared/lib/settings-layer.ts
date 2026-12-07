import { inject, ref } from 'vue';

import type { InjectionKey, Ref } from 'vue';

/**
 * The settings window's layer for a picture viewer: `p-settings` draws an empty, click-through element over the
 * whole box and provides it here; a section teleports its viewer into `el` and sets `open` while one shows, so the page
 * makes the list and the section `inert` and Tab, Esc and the wheel belong to the viewer alone.
 */
export interface SettingsLayer {
  /** The layer's element, once the page has drawn it; `null` before that and outside the settings page. */
  el: Ref<HTMLElement | null>;
  /** A viewer is showing in the layer: the page behind it is `inert`. */
  open: Ref<boolean>;
}

/** The key `p-settings` provides its layer under. */
export const SETTINGS_LAYER: InjectionKey<SettingsLayer> = Symbol('settings-layer');

/**
 * The layer of the settings page above the caller, or a private idle one where there is no page (a unit test, the `/kit`
 * showcase): `el` stays `null` and nothing reacts to `open`, so a section never needs the page around it.
 */
export function useSettingsLayer(): SettingsLayer {
  return inject(
    SETTINGS_LAYER,
    () => ({ el: ref<HTMLElement | null>(null), open: ref(false) }),
    true,
  );
}
