import { w } from '../../i18n/index.ts';
import { copyText } from '../../lib/index.ts';
import { showToast } from './toasts.ts';

/**
 * Puts `text` on the clipboard and says in one toast whether it worked: `done` («Скопійовано» unless the caller names the thing:
 * «Шлях скопійовано», «Адресу скопійовано») or «Не скопійовано».
 */
export async function copyWithToast(
  text: string,
  done = w().web.shared.ui.toast.copied,
): Promise<void> {
  showToast({ text: (await copyText(text)) ? done : w().web.shared.ui.toast.notCopied });
}
