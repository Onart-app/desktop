import { swapFlips } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { quiet } from './draft-burst.ts';
import { useDraftStore } from './draft-store.ts';
import { w } from '../../shared/i18n/index.ts';

/**
 * «Замінити» of a saved text (the prompt's or the negative's bookmark): the field `field` of the draft takes `text` over everything and a toast
 * says «Замінено: …», whose «Скасувати» is a row of the action history that swaps the field's text now for the one it had (text typed since is kept
 * for the redo). The negative is a field of the panel's burst row, but this act has its row, so its writes run under `quiet`.
 */
export function replaceFieldText(field: 'prompt' | 'negative', text: string, name: string): void {
  const draft = useDraftStore();
  const write = (value: string): void => {
    quiet(() => {
      draft[field] = value;
    });
  };
  const before = draft[field];
  write(text);
  showToast({
    text: w().web.features.compose.replaced(name),
    mark: 'replace' as const,
    ...swapFlips(before, { read: () => draft[field], write }),
  });
}
