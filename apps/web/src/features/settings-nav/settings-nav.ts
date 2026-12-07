import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { sectionTarget, useLocalTypeStore } from '../../entities/local-models/index.ts';
import { PHONE_QUERY, useCatalogToggles, useMediaQuery } from '../../shared/lib/index.ts';
import { stepSectionBack } from './section-keys.ts';
import { noteSettingsKey, settingsKey } from './settings-keys.ts';
import { useSettingsNavStore } from './settings-nav-store.ts';

import type { SectionTarget } from '../../entities/local-models/index.ts';
import type { SettingsOpener } from './settings-nav-store.ts';
import type { LocationQueryRaw } from 'vue-router';

/**
 * The name of the route that exists only while settings can open: `/settings/:section?` is an old link and redirects to
 * `?settings=<section>` over the studio. Its presence is what `available` reads (no sections, no route, no gear).
 */
export const SETTINGS_ROUTE = 'settings';

/** The gear in the top bar carries `data-settings-gear`, so focus can find it again after the modal closes. */
const GEAR = '[data-settings-gear]';

/** The query without the keys in `drop`. */
function without(query: LocationQueryRaw, drop: readonly string[]): LocationQueryRaw {
  return Object.fromEntries(Object.entries(query).filter(([key]) => !drop.includes(key)));
}

/** The element focus returns to: the gear if it opened settings, else what had focus (the page body counts as nothing). */
function openerElement(by: SettingsOpener): HTMLElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  if (by === 'gear') {
    return document.querySelector<HTMLElement>(GEAR);
  }
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

/**
 * Applies what the section id `id` stands for and returns the section the query takes: an old id of a catalog (`models`, `loras`, `llm`, `helpers`) or a type id sets the type «Локальні моделі» shows and is that section
 * (`sectionTarget`); any other id is itself. The one door every opener goes through.
 */
function settle(id: string, pick: (type: NonNullable<SectionTarget['type']>) => void): string {
  const target = sectionTarget(id);
  if (target.type !== undefined) {
    pick(target.type);
  }
  return target.section;
}

/**
 * How the SPA opens, switches and closes the settings modal. Settings is
 * a window over the page the user is on, addressed by the query `?settings=<section>` (as `?frame=` is for the
 * preview), so the studio behind stays mounted. Opening pushes one entry and keeps the rest of the query, `frame` and `info` too: the frame viewer stays open under the
 * modal and closing the settings returns to it; on desktop switching a section replaces the entry, so Back closes the modal; on the phone the list and
 * each section are entries of their own (opening a section pushes) and ← steps back through them. Closing goes
 * back through every entry the visit added when the entry before it is the app's own, else replaces the query
 * without `settings`. `available` is false while the router has no settings route (no sections), and the gear is not drawn then.
 */
export function useSettingsNav() {
  const router = useRouter();
  const route = useRoute();
  const store = useSettingsNavStore();
  const phone = useMediaQuery(PHONE_QUERY);
  const types = useLocalTypeStore();

  const available = computed(() => router.hasRoute(SETTINGS_ROUTE));
  const isOpen = computed(() => typeof route.query.settings === 'string');
  /** The section in the query, an old id read as the section it became; null on the list (an empty value). */
  const section = computed(() =>
    typeof route.query.settings === 'string' && route.query.settings !== ''
      ? sectionTarget(route.query.settings).section
      : null,
  );

  /**
   * Opens the modal (the list on the phone; on desktop the section last shown this session, else the first, which the modal
   * picks); with `section` it opens that section (the generate toast's «Встановити» goes straight to «Локальний рушій»); with the
   * window already open and a `section` it switches to it, so a toast's way out is never a dead button over open settings. An old catalog id opens «Локальні моделі» at that type (`settle`).
   */
  function open(by: SettingsOpener, section?: string): void {
    if (!available.value) {
      return;
    }
    if (isOpen.value) {
      if (section !== undefined) {
        choose(section);
      }
      return;
    }
    store.begin(openerElement(by));
    void router.push({
      query: {
        ...route.query,
        settings:
          section === undefined
            ? phone.value
              ? ''
              : (store.lastSection ?? '')
            : settle(section, types.pick),
      },
    });
  }

  /** Closes the whole modal: back to the entry before it, or the same page without `settings` when the visit began here. */
  function close(): void {
    if (store.hasPrevious) {
      router.go(-store.depth);
    } else {
      void router.replace({ query: without(route.query, ['settings']) });
    }
  }

  /** The gear and Ctrl+, : open when closed, close when open. */
  function toggle(by: SettingsOpener): void {
    if (isOpen.value) {
      close();
    } else {
      open(by);
    }
  }

  /** Shows section `id`: a replace on desktop (Back closes), a push on the phone (← returns). */
  function choose(asked: string): void {
    const id = settle(asked, types.pick);
    if (id === section.value) {
      return;
    }
    const location = { query: { ...route.query, settings: id } };
    if (phone.value) {
      store.depth += 1;
      void router.push(location);
    } else {
      void router.replace(location);
    }
  }

  /** The phone's ←: the open page of a section steps back as Esc does (the model's settings, then the model's page), else a section goes to the list, the list to the page. */
  function back(): void {
    if (stepSectionBack()) {
      return;
    }
    if (section.value === null) {
      close();
    } else if (store.depth > 1) {
      router.back();
    } else {
      void router.replace({ query: { ...route.query, settings: '' } });
    }
  }

  return { available, isOpen, section, open, close, toggle, choose, back };
}

/**
 * Calls `close` each time the settings window opens (call it once, in the setup of a popover, window or sheet of the page): the
 * settings window is the one layer over the page, so a layer left open under it would give Esc two to choose between.
 */
export function useCloseOnSettings(close: () => void): void {
  const nav = useSettingsNav();
  watch(nav.isOpen, (opened) => {
    if (opened) {
      close();
    }
  });
}

/**
 * Keeps the visit's bookkeeping for the settings modal (call it once, in the modal): adopts a visit that did
 * not start at the gear (a link, a reload), follows Back and Forward so the entry count stays true, and
 * forgets the visit when the modal goes away. Focus goes back to where the user came from (`store.opener`) through the modal's own
 * `c-modal-box`, which the page hands the opener.
 */
export function useSettingsSession(): void {
  const router = useRouter();
  const route = useRoute();
  const store = useSettingsNavStore();
  const toggles = useCatalogToggles();
  const types = useLocalTypeStore();
  // a window opened by an address with an old catalog id (`?settings=llm`) takes the type and the address names the section it became; the path is watched
  // as well, since the studio page's own redirect (`/` to the first project) can overtake the replace and put the old query back
  watch(
    () => [route.fullPath, route.query.settings],
    () => {
      const id = route.query.settings;
      if (typeof id !== 'string' || id === '') {
        return;
      }
      const now = settle(id, types.pick);
      if (now !== id) {
        void router.replace({ query: { ...route.query, settings: now } });
      }
    },
    { immediate: true },
  );
  let stop: (() => void) | undefined;

  onMounted(() => {
    const back: unknown = router.options.history.state.back;
    store.adopt(typeof back === 'string' && !back.includes('settings='));
    stop = router.options.history.listen((_to, _from, info) => {
      store.depth = Math.max(1, store.depth + info.delta);
    });
  });
  onBeforeUnmount(() => {
    stop?.();
    // the catalogs open whole next time: «Лише встановлені» is kept only while the settings stay open
    toggles.reset();
    store.end();
  });
}

/**
 * Binds Ctrl+, (flip the page), Esc (close it) and Ctrl+S (kept from the browser) on the window; the app root calls it once. Nothing
 * happens while there is no settings route.
 */
export function useSettingsKeys(): void {
  const nav = useSettingsNav();
  const store = useSettingsNavStore();

  // what the user did last, so a window opened by a click puts focus on its list without a ring
  const onPointer = (): void => {
    store.byPointer = true;
  };
  const onAnyKey = (): void => {
    store.byPointer = false;
  };

  function onKeydown(event: KeyboardEvent): void {
    const action = settingsKey(event, nav.isOpen.value);
    if (action === null || !nav.available.value) {
      return;
    }
    event.preventDefault();
    noteSettingsKey(event, action);
    if (action === 'toggle') {
      nav.toggle('other');
    } else if (action === 'close') {
      nav.close();
    }
  }

  onMounted(() => {
    window.addEventListener('keydown', onKeydown);
    window.addEventListener('keydown', onAnyKey, true);
    window.addEventListener('pointerdown', onPointer, true);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown);
    window.removeEventListener('keydown', onAnyKey, true);
    window.removeEventListener('pointerdown', onPointer, true);
  });
}
