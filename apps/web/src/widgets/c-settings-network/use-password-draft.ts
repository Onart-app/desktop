import { computed, onScopeDispose, ref } from 'vue';

import { passwordFormWords } from './network-view.ts';

import type { NetworkNote } from './network-view.ts';

/**
 * The «Пароль» field's draft and what stands around it (`use-password.ts` owns the rules): the typed text, the eye, the refusal
 * under the field, and the ask «Спершу задайте пароль» that a switch pressed on with no password stored leaves (`ask` also puts
 * the caret in the field: `focusTick` counts the asks; `forAccess` marks that the access switch waits for the first password,
 * which `accessAsked` tells). The typed password lives here and nowhere else; `clear` forgets it, and so does the scope's end.
 */
export function usePasswordDraft() {
  const draft = ref('');
  const shown = ref(false);
  const refusal = ref<string | null>(null);
  const asking = ref(false);
  const focusTick = ref(0);
  let accessWaits = false;

  /** Forgets the ask (the note and the access switch's wait). */
  function dropAsk(): void {
    asking.value = false;
    accessWaits = false;
  }

  /** Forgets what was typed and every state around it. */
  function clear(): void {
    draft.value = '';
    shown.value = false;
    refusal.value = null;
    dropAsk();
  }

  onScopeDispose(clear);

  return {
    draft,
    shown,
    refusal,
    asking,
    focusTick,
    dropAsk,
    clear,
    /** Asks for the first password: the field takes the focus; `forAccess` marks that the access switch waits for it. */
    ask: (forAccess = false): void => {
      asking.value = true;
      accessWaits = forAccess;
      focusTick.value += 1;
    },
    /** Whether the access switch is waiting for the first password. */
    accessAsked: (): boolean => accessWaits,
    /** A typed edit takes the refusal away. */
    edit: (): void => {
      refusal.value = null;
    },
    /** Esc in the field takes an unsent edit, a refusal or the ask back and keeps the page open; with none it lets the page close. */
    onEscape: (event: KeyboardEvent): void => {
      if (draft.value !== '' || refusal.value !== null || asking.value) {
        clear();
        event.preventDefault();
      }
    },
    /** The note on the field's label line: a refusal, else the ask. */
    note: computed<NetworkNote>(() =>
      refusal.value === null
        ? { kind: 'facts', parts: asking.value ? [passwordFormWords().setFirst] : [] }
        : { kind: 'refusal', text: refusal.value },
    ),
  };
}
