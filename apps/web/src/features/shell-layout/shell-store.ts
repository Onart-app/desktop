import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

import { clamp } from '../../shared/lib/index.ts';

/** The right panel's width limits and default, in px: mirrors `panel-right-min / -max / panel-right` in variables.sass. */
export const RIGHT_MIN = 416;
export const RIGHT_MAX = 600;
export const RIGHT_DEFAULT = 420;

/** The page's layout class: the panels sit beside the gallery, the projects panel over it on a tablet, or as a drawer and a tab. */
export type ShellLayout = 'desktop' | 'tablet' | 'phone';

/** The phone's two tabs. */
type PhoneTab = 'gallery' | 'params';

const STORAGE_KEY = 'onart.shell';

interface Saved {
  left?: boolean;
  rightWidth?: number;
}

/** What an earlier visit left behind; anything unreadable or of the wrong shape is ignored (an old `right` too: the right panel never collapses). */
function load(): Saved {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) {
      return {};
    }
    const raw = parsed as Record<string, unknown>;
    return {
      ...(typeof raw.left === 'boolean' ? { left: raw.left } : {}),
      ...(typeof raw.rightWidth === 'number' ? { rightWidth: raw.rightWidth } : {}),
    };
  } catch {
    return {};
  }
}

function save(state: Saved): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // private window or blocked storage: the layout simply is not remembered
  }
}

/**
 * UI state of the studio frame (Pinia holds UI state): whether the projects panel is open
 * (collapsed, only its toggle stays over the gallery head), the right panel's width, and the
 * phone's drawer and tab. The right panel never collapses, so it has no flag. Desktop choices are remembered in
 * `localStorage` (a convenience: it works without it). On a first visit the panel's state follows the screen (`start`, `follow`: collapsed
 * on a compact one, open again when the page widens) and is not remembered: only a change the user makes is his choice.
 */
export const useShellStore = defineStore('shell', () => {
  const saved = load();
  const left = ref(saved.left ?? true);
  const rightWidth = ref(clamp(saved.rightWidth ?? RIGHT_DEFAULT, RIGHT_MIN, RIGHT_MAX));
  /** The phone's project drawer. */
  const drawer = ref(false);
  const tab = ref<PhoneTab>('gallery');
  let started = false;
  /** The state the screen put the left panel in while the user has not chosen one (not remembered); null once he has. */
  let applied: boolean | null = null;

  watch([left, rightWidth], () => {
    if (applied !== null && left.value !== applied) {
      applied = null;
    }
    save({ ...(applied === null ? { left: left.value } : {}), rightWidth: rightWidth.value });
  });

  /** Applies the first-visit default once: the left panel starts collapsed on a compact screen, and the choice stays open. */
  function start(compactStart: boolean): void {
    if (!started && saved.left === undefined) {
      applied = !compactStart;
      left.value = applied;
    }
    started = true;
  }

  /** The page crossed the compact width: a panel nobody chose follows the screen (opens again on a wider page); a chosen one stays. */
  function follow(compact: boolean): void {
    if (applied !== null) {
      applied = !compact;
      left.value = applied;
    }
  }

  /** Opens or closes the projects panel (the drawer on a phone); Ctrl+\ and the panel's own icon call it. */
  function toggleLeft(layout: ShellLayout): void {
    if (layout === 'phone') {
      drawer.value = !drawer.value;
      return;
    }
    left.value = !left.value;
  }

  /** Sets the right panel's width, kept inside its limits. */
  function setRightWidth(px: number): void {
    rightWidth.value = Math.round(clamp(px, RIGHT_MIN, RIGHT_MAX));
  }

  return {
    left,
    rightWidth,
    drawer,
    tab,
    start,
    follow,
    toggleLeft,
    setRightWidth,
  };
});
