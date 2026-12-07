import { useConfirmAsk } from '../../shared/lib/index.ts';

/**
 * The one question of a press that makes more frames than a request holds: the panel draws a `c-confirm` over `open` and `frames`,
 * the press awaits `ask(frames)`. «Запустити» is `confirm()`; «Скасувати», Esc and a press outside close `open` with no answer, which
 * is a no. Call it in `setup`.
 */
export function useActQuestion() {
  const { open, subject, ask, confirm } = useConfirmAsk(0);
  // `ask(count)` asks whether to run `count` frames; resolves true only on «Запустити»
  return { open, frames: subject, ask, confirm };
}
