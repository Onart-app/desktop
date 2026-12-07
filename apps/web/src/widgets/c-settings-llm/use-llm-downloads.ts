import { useQueryClient } from '@tanstack/vue-query';

import { useDownloadStop } from '../../entities/downloads/index.ts';
import { refusalOf } from '../../entities/llm/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { useHubDownload } from '../../shared/lib/index.ts';

/**
 * What the Hugging Face tab's buttons do: queue one quant of a repo (its projector follows on its own), stop one, open
 * the model folder. A download answers at once and the `llm.download` events carry the rest into the cache; a refusal is read from the
 * error's code and typed reason (`entities/llm` `refusalOf`), shown as one fact line (`refusal`), and refetches the hub, because it says
 * the lists changed; it is cleared when the tab or window regains focus (it is a fact about the moment of the press) and by the next
 * press. Stopping a download toasts «Завантаження зупинено» [Скасувати], which queues the file again.
 */
export function useLlmDownloads() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const { stop } = useDownloadStop();

  const refreshHub = (): void => {
    void queryClient.invalidateQueries({ queryKey: orpc.llm.hubList.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.llm.hubDetail.key() });
  };
  /** `refusal`: why the last download did not start, as one fact line (null when it did); `sending`: a request is on its way. */
  const { refusal, sending, run } = useHubDownload({ refusalOf, refresh: refreshHub });

  /** Stops one queued or running file; the toast's «Скасувати» queues it again. */
  function cancel(repo: string, path: string): Promise<void> {
    return stop({ catalog: 'llm', repo, path });
  }

  /** Queues `path` of `repo`. */
  function download(repo: string, path: string): Promise<void> {
    return run(async () => {
      const { files } = await client.llm.download({ repo, path });
      if (files.some((file) => file.state.state === 'present')) {
        refreshHub();
        void queryClient.invalidateQueries({ queryKey: orpc.llm.installed.key() });
      }
    });
  }

  return { refusal, sending, download, cancel };
}
