import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';

/** Who opened the settings modal: the gear (focus goes back to it) or a key or a link (focus goes back to what had it, else the gallery). */
export type SettingsOpener = 'gear' | 'other';

/**
 * The settings modal's navigation memory (UI state, remembered for one visit): who opened it, whether
 * the entry before it belongs to the app, and how many history entries the visit added, so closing
 * returns to the studio in one step even from a section that was pushed on the phone.
 */
export const useSettingsNavStore = defineStore('settings-nav', () => {
  /** A visit is under way (the page is open). */
  const active = ref(false);
  /** The element focus returns to when the modal closes (null: a link or a reload opened it, or nothing had focus). */
  const opener = shallowRef<HTMLElement | null>(null);
  /** The entry before the visit is the app's own, so closing can go back to it. */
  const hasPrevious = ref(false);
  /** History entries the visit added (the list, then a section on the phone). */
  const depth = ref(1);
  /** The section last shown, kept for the whole session: the gear reopens on it (desktop) and the phone's list focuses its row. */
  const lastSection = ref<string | null>(null);
  /** The last thing the user did before the window opened was a pointer press, not a key: focus then lands on the list without a ring. */
  const byPointer = ref(false);

  /** The app opens settings itself: the previous entry is the app's; `from` is where focus returns to. */
  function begin(from: HTMLElement | null): void {
    active.value = true;
    opener.value = from;
    hasPrevious.value = true;
    depth.value = 1;
  }

  /** The page was reached some other way (a link, a reload): `previous` says whether the app's own entry sits before it. */
  function adopt(previous: boolean): void {
    if (!active.value) {
      active.value = true;
      opener.value = null;
      hasPrevious.value = previous;
      depth.value = 1;
    }
  }

  /** The visit is over. */
  function end(): void {
    active.value = false;
    opener.value = null;
  }

  return { opener, hasPrevious, depth, lastSection, byPointer, begin, adopt, end };
});
