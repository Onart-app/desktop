import { w } from '../../i18n/index.ts';
import { showToast } from './toasts.ts';

/**
 * Sends one `*.order` call of the user's own order (frames, projects or workspaces) and answers whether the studio took it.
 * A refusal is «Не вдалося змінити порядок»; a success with `back` (the call that undoes it) is one toast «Порядок змінено» with
 * «Скасувати» (a later change replaces its toast, each with a row of the action history of its own), which sends `back`; its redo
 * sends `call` again. A flip rethrows a refusal for the history to tell: the lists follow the event, and a key or a drop that moved
 * a frame out of view or onto the wrong place can be taken back. A call that answers `false` changed nothing: it makes no
 * toast and no row, and the caller says so. `text` words the toast (default «Порядок змінено»).
 */
export async function askOrder(
  call: () => Promise<unknown>,
  back?: () => Promise<unknown>,
  frames?: readonly string[],
  text = w().web.shared.ui.toast.orderChanged,
): Promise<boolean> {
  let changed: unknown;
  try {
    changed = await call();
  } catch {
    showToast({ text: w().web.shared.ui.toast.orderFailed, failed: true });
    return false;
  }
  if (back !== undefined && changed !== false) {
    showToast({
      text,
      ...(frames === undefined ? { mark: 'order' as const } : { frames }),
      undo: async () => {
        await back();
      },
      redo: async () => {
        await call();
      },
    });
  }
  return true;
}
