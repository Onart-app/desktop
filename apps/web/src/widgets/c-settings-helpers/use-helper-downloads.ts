import { useQueryClient } from '@tanstack/vue-query';

import { w } from '../../shared/i18n/index.ts';

import { refusalOf } from '../../entities/helpers/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { useHubDownload } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

/**
 * What the buttons of the helper-models catalog do: queue one row's file, stop one, open a kind's folder. A download answers at once and the `helpers.download` events carry the rest into the cache;
 * a refusal is read from the error's code and typed reason (`entities/helpers` `refusalOf`), shown as one fact line (`refusal`) and refetches the catalog, because it says the lists changed.
 */
export function useHelperDownloads() {
  const { client, orpc } = useStudioApi();
  const queryClient = useQueryClient();
  const { refusal, sending, run } = useHubDownload({
    refusalOf,
    refresh: () => void queryClient.invalidateQueries({ queryKey: orpc.helpers.key() }),
  });

  /** Queues the file of the row `id`. */
  const download = (id: string): Promise<void> =>
    run(async () => {
      await client.helpers.download({ id });
    });

  /** Stops the row's queued or running download. */
  async function cancel(id: string): Promise<void> {
    try {
      await client.helpers.cancel({ id });
    } catch {
      showToast({ text: w().web.widgets.cSettingsHelpers.notStopped, failed: true });
    }
  }

  /** Opens the folder of a kind in Explorer. */
  async function openFolder(
    kind: Parameters<typeof client.helpers.openFolder>[0]['kind'],
  ): Promise<void> {
    try {
      await client.helpers.openFolder({ kind });
    } catch {
      showToast({ text: w().common.folderNotOpened, failed: true });
    }
  }

  return { refusal, sending, download, cancel, openFolder };
}
