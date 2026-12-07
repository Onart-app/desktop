import { useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { useConfirmAsk } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

/**
 * «Спорожнити кошик»: the one question (frames go for good, so it asks first; the host draws `c-empty-trash-ask` over `ask`) and then `storage.emptyTrash`, once.
 * `empty(bytes)` says what the answer frees in the question; it resolves true when the trashes were emptied. The toast says how many frames stayed, or that the call failed. Call it in `setup`.
 */
export function useEmptyTrash() {
  const { client } = useStudioApi();
  const ask = useConfirmAsk<number>(0);

  async function empty(bytes: number): Promise<boolean> {
    if (!(await ask.ask(bytes))) {
      return false;
    }
    const words = w().web.entities.storage;
    try {
      const done = await client.storage.emptyTrash();
      showToast({ text: done.left === 0 ? words.emptied : words.emptiedLeft(done.left) });
      return true;
    } catch {
      showToast({ text: words.emptyFailed, failed: true });
      return false;
    }
  }

  return { ask, empty };
}
