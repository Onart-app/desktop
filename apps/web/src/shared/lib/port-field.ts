import { RESERVED_PORTS, isReservedPort } from '@onart/contracts';
import { ref, watch } from 'vue';

import { w } from '../i18n/index.ts';
import { isEnter } from './control-keys.ts';
import { focusLeft } from './focus-left.ts';

import type { ComputedRef } from 'vue';

/** The words of the refusals every settings section's port field shares: the two the page makes before sending, and the studio's own. */
export const PORT_WORDS = {
  get number() {
    return w().web.shared.lib.portField.number;
  },
  get figma() {
    return w().web.shared.lib.portField.figma(RESERVED_PORTS.from, RESERVED_PORTS.to);
  },
  /** The studio refused a port the page let through. */
  get studio() {
    return w().web.shared.lib.portField.studio;
  },
  /** Another program holds the port the studio was asked to move to. */
  get busy() {
    return w().web.shared.lib.portField.busy;
  },
};

/** The result of {@link judgePort}: the port to send, or the refusal to show under the field. */
export type PortCheck = { ok: true; port: number } | { ok: false; text: string };

/** What {@link judgePort} judges by. */
export interface PortRules {
  /** The port an empty field means. */
  fallback: number;
  /** The words of a text that is no whole number from 1 to 65535. */
  number: string;
  /** The words of a port in the Figma plugin range (9223–9232). */
  figma: string;
  /** A further refusal (the contract's own, stricter rule): its words, or null when the port passes. */
  more?: (port: number) => string | null;
}

/**
 * Judges what was typed into a settings section's port field before anything is sent: empty is `fallback`, anything but a
 * whole number 1–65535 and a port of the Figma range are refused with the rules' words, and `more` may refuse further.
 * Nothing is sent for a refusal; the field keeps the text.
 */
export function judgePort(typed: string, rules: PortRules): PortCheck {
  const text = typed.trim();
  if (text === '') {
    return { ok: true, port: rules.fallback };
  }
  const port = /^\d{1,5}$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    return { ok: false, text: rules.number };
  }
  if (isReservedPort(port)) {
    return { ok: false, text: rules.figma };
  }
  const refused = rules.more?.(port) ?? null;
  return refused === null ? { ok: true, port } : { ok: false, text: refused };
}

/** The text of a port field for a configured port: the default is left empty, so its placeholder draws it in the tertiary tone. */
export const portText = (port: number, fallback: number): string =>
  port === fallback ? '' : String(port);

/**
 * The two listeners of a port field: Enter takes the caret out of the field (which commits like leaving it), and focus leaving
 * commits, but the window losing focus (Alt+Tab) does not: the typed port is not final. `commit` answers `true` when the value
 * was refused: the caret then goes back into the field, so Esc takes the edit back (it would close the modal from anywhere
 * else) and the refusal under the field is read where it was typed.
 */
export function portFieldListeners(commit: () => boolean | Promise<boolean>): {
  onKeydown: (event: KeyboardEvent) => void;
  onFocusOut: (event?: FocusEvent) => void;
} {
  return {
    onKeydown: (event) => {
      if (isEnter(event) && event.target instanceof HTMLInputElement) {
        event.target.blur();
      }
    },
    onFocusOut: (event) => {
      if (!focusLeft()) {
        return;
      }
      const input = event?.target;
      void Promise.resolve(commit()).then((refused) => {
        if (refused && input instanceof HTMLInputElement && input.isConnected) {
          input.focus();
        }
      });
    },
  };
}

/** What {@link usePortField} is made of; each section brings its own rules and its own call. */
export interface PortFieldOptions {
  /** Judges the typed text before anything is sent. */
  check: (typed: string) => PortCheck;
  /** The text of the field for a configured port (the default is the empty text). */
  draft: (port: number) => string;
  /** The one `settings.set` of a good port; answers the port now stored. */
  send: (port: number) => Promise<number>;
  /** The words under the field for a refusal of `send`. */
  refusalOf: (error: unknown) => string;
}

/**
 * A settings section's «Порт» field: the draft text and the refusal under it. A commit is judged by `check` before anything is
 * sent (a refusal keeps the typed text); a good port is ONE `send`, whose refusal is worded by `refusalOf`; a commit while
 * one is in flight does nothing. The draft follows the stored port (a change made anywhere).
 */
export function usePortField(stored: ComputedRef<number>, options: PortFieldOptions) {
  const text = ref('');
  const refusal = ref<string | null>(null);
  let sending = false;

  watch(
    stored,
    (now) => {
      text.value = options.draft(now);
      refusal.value = null;
    },
    { immediate: true },
  );

  /** A commit: focus left the field or Enter. Answers `true` when the value was refused (the caret goes back into the field). */
  async function commit(): Promise<boolean> {
    if (sending) {
      return false;
    }
    const check = options.check(text.value);
    if (!check.ok) {
      refusal.value = check.text;
      return true;
    }
    refusal.value = null;
    if (check.port === stored.value) {
      text.value = options.draft(stored.value);
      return false;
    }
    sending = true;
    try {
      text.value = options.draft(await options.send(check.port));
    } catch (error) {
      refusal.value = options.refusalOf(error);
      return true;
    } finally {
      sending = false;
    }
    return false;
  }

  /** Esc in the field: takes an unsent edit or a refusal back and keeps the page open; with nothing to take back it lets the page close. */
  function onEscape(event: KeyboardEvent): void {
    if (text.value !== options.draft(stored.value) || refusal.value !== null) {
      text.value = options.draft(stored.value);
      refusal.value = null;
      event.preventDefault();
    }
  }

  return { text, refusal, commit, onEscape };
}
