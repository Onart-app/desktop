import { ref, watch } from 'vue';

/**
 * The one mechanic of a yes / no question a press awaits: the host draws a `c-confirm` over `open` and `subject`, the press awaits
 * `ask(subject)`. The confirm's button is `confirm()`; its «Скасувати», Esc and a press outside close `open` with no answer, which is a no.
 * One question at a time: a new ask answers the open one no. `initial` is what `subject` holds before the first ask. Call it in `setup`.
 */
export function useConfirmAsk<T>(initial: T) {
  const open = ref(false);
  const subject = ref(initial);
  let settle: ((yes: boolean) => void) | null = null;

  /** Ends the question with `yes`; a second ending of the same question changes nothing. */
  function answer(yes: boolean): void {
    const done = settle;
    settle = null;
    open.value = false;
    done?.(yes);
  }

  // the dialog closes `open` before it emits its confirm: this watcher runs after the emit, so the confirm has answered by then
  watch(open, (shown) => {
    if (!shown) {
      answer(false);
    }
  });

  /** Asks about `asked`; resolves true only on the confirm. */
  function ask(asked: T): Promise<boolean> {
    settle?.(false);
    subject.value = asked;
    open.value = true;
    return new Promise<boolean>((resolve) => {
      settle = resolve;
    });
  }

  return {
    open,
    subject,
    ask,
    /** The dialog's own close (Esc, a press outside, «Скасувати»): the model of its `open`. */
    setOpen: (shown: boolean): void => {
      open.value = shown;
    },
    confirm: (): void => {
      answer(true);
    },
  };
}
