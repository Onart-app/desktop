import { onBeforeUnmount, onMounted } from 'vue';

/**
 * Remembers which keys are down, so a choice that appears under a held key cannot be answered by that key. The press that commits a
 * folder (Enter in its field) is still down, or still about to be typed, when the choice takes focus; the button it lands on
 * would take the same press as its own.
 */
export function createKeyGuard() {
  const held = new Set<string>();
  const blocked = new Set<string>();
  return {
    /** A key went down. */
    down: (code: string): void => {
      held.add(code);
    },
    /** A key was released: it may answer from now on. */
    up: (code: string): void => {
      held.delete(code);
      blocked.delete(code);
    },
    /** Every key down now is barred until it is released. */
    arm: (): void => {
      blocked.clear();
      for (const code of held) {
        blocked.add(code);
      }
    },
    /** The window lost focus: no key is known to be down. */
    reset: (): void => {
      held.clear();
      blocked.clear();
    },
    /** Whether a click is a barred key's: a click made by a key (`detail` 0) while a barred key is still down. A pointer click is never barred. */
    blocks: (event: { detail: number }): boolean => event.detail === 0 && blocked.size > 0,
  };
}

/** The key guard listening on the window while the component lives. */
export function useChoiceGuard() {
  const guard = createKeyGuard();
  const onDown = (event: KeyboardEvent): void => {
    guard.down(event.code);
  };
  const onUp = (event: KeyboardEvent): void => {
    guard.up(event.code);
  };
  onMounted(() => {
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', guard.reset);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onDown, true);
    window.removeEventListener('keyup', onUp, true);
    window.removeEventListener('blur', guard.reset);
  });
  return guard;
}
