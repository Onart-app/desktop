import { defineStore } from 'pinia';
import { shallowRef } from 'vue';

import type { UiCommandEnvelope } from './door.ts';
import type { UiFill, UiResult } from '@onart/contracts';

/** What the open parameters panel gives the window door: its fill and its short state. */
export interface PanelSeat {
  fill: (fill: UiFill) => Promise<UiResult>;
  summary: () => Record<string, unknown>;
}

/**
 * Where the pieces of the window door meet (UI state, nothing the studio keeps): the page's door, which hears each `ui.command`
 * event, and the parameters panel's seat, which exists while the panel is mounted. The event stream (`app/create-studio-app.ts`) calls
 * `hear`; the app root `bind`s the door; the panel `seat`s itself.
 */
export const useWindowDoor = defineStore('window-door', () => {
  const door = shallowRef<((event: UiCommandEnvelope) => Promise<void>) | null>(null);
  const panel = shallowRef<PanelSeat | null>(null);

  /** Hands a `ui.command` event to the door; a page with none bound (a guard page) hears nothing. */
  function hear(event: UiCommandEnvelope): void {
    void door.value?.(event);
  }

  /** Binds the page's door; returns the function that unbinds it. */
  function bind(next: (event: UiCommandEnvelope) => Promise<void>): () => void {
    door.value = next;
    return () => {
      if (door.value === next) {
        door.value = null;
      }
    };
  }

  /** Seats the parameters panel; returns the function that takes it away. */
  function seat(next: PanelSeat): () => void {
    panel.value = next;
    return () => {
      if (panel.value === next) {
        panel.value = null;
      }
    };
  }

  return { panel, hear, bind, seat };
});
