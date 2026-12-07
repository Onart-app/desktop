import { w } from '../../shared/i18n/index.ts';
import { useMutation, useQueryClient } from '@tanstack/vue-query';

import { useDownloadStop } from '../../entities/downloads/index.ts';
import { refusalOf } from '../../entities/lora/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { useHubDownload } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

const t = () => w().web.widgets.cSettingsLoras;

/**
 * What the «LoRA» section's buttons do: queue one file of a repo for the chosen model, stop one, open the
 * drop folder, save a LoRA's trigger words. A download answers at once and the `loras.download` events carry the rest into the
 * cache, so its answer is written nowhere (a file that was already here only refreshes the lists). A refusal is read from the
 * error's code and typed reason (`refusalOf`), shown as one fact line, and refetches the Hugging Face lists, because it says they changed; it
 * is cleared when the tab or window regains focus (it is a fact about the moment of the press) and by the next press. Stopping a
 * download toasts «Завантаження зупинено» [Скасувати], which queues the file again for the model it was stopped under, even if another model
 * is chosen by then (the `.part` resumes).
 */
export function useLoraActions(model: () => string | undefined) {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const saveWords = useMutation(orpc.loras.setTriggerWords.mutationOptions());
  const { stop } = useDownloadStop();

  const refreshHub = (): void => {
    void queryClient.invalidateQueries({ queryKey: orpc.loras.hubList.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.loras.hubDetail.key() });
  };
  /** `refusal`: why the last download did not start, as one fact line (null when it did); `sending`: a request is on its way. */
  const { refusal, sending, run } = useHubDownload({ refusalOf, refresh: refreshHub });

  /** Queues `path` of `repo` for `id` (default: the model chosen now). */
  function download(repo: string, path: string, id: string | undefined = model()): Promise<void> {
    if (id === undefined) {
      return Promise.resolve();
    }
    return run(async () => {
      const { file } = await client.loras.download({ model: id, repo, path });
      if (file.state.state === 'present') {
        refreshHub();
        void queryClient.invalidateQueries({ queryKey: orpc.loras.list.key() });
      }
    });
  }

  /** Stops one queued or running file; the toast's «Скасувати» queues it again for the model it was queued for, not the one chosen by then. */
  function cancel(repo: string, path: string): Promise<void> {
    return stop({ catalog: 'loras', repo, path, model: model() });
  }

  /** Opens the LoRA drop folder in Explorer. */
  async function openFolder(): Promise<void> {
    try {
      await client.loras.openFolder();
    } catch {
      showToast({ text: w().common.folderNotOpened, failed: true });
    }
  }

  /** Stores the user's trigger words for a catalog file (an empty list forgets them); the catalog is read again after. */
  async function setWords(name: string, words: string[]): Promise<void> {
    try {
      await saveWords.mutateAsync({ name, triggerWords: words });
      await queryClient.invalidateQueries({ queryKey: orpc.loras.list.key() });
    } catch {
      showToast({ text: t().triggersNotSaved, failed: true });
      await queryClient.invalidateQueries({ queryKey: orpc.loras.list.key() });
    }
  }

  return { refusal, sending, download, cancel, openFolder, setWords };
}
