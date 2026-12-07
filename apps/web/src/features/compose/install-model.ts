import { computed, onBeforeUnmount, ref, watch } from 'vue';

import { useActiveDownloads } from '../../entities/downloads/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { errorToast } from './error-text.ts';
import { w } from '../../shared/i18n/index.ts';

/**
 * `install(model)`: fetches every file the model lacks (`models.download`) and answers when none of them is left on the download chain —
 * done, failed or cancelled alike; the caller sends the frame next, and a file that did not arrive is refused again with its own words.
 * The chain is the downloads list the events keep current (read once after queuing, so the list is not older than the call); nothing polls.
 * Resolves false at once when the call fails (a toast says why) and when the page it was asked from has gone. Call it in `setup`.
 */
export function useInstallModel(): (model: string) => Promise<boolean> {
  const { client } = useStudioApi();
  const downloads = useActiveDownloads();
  const alive = ref(true);
  onBeforeUnmount(() => {
    alive.value = false;
  });

  /** Resolves when the model has no file on the chain, or the page has gone. */
  const untilFetched = (model: string): Promise<void> => {
    const over = computed(
      () =>
        !alive.value ||
        !(downloads.data.value?.downloads ?? []).some(
          (file) => file.catalog === 'models' && file.target === model,
        ),
    );
    if (over.value) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const stop = watch(over, (done) => {
        if (done) {
          stop();
          resolve();
        }
      });
    });
  };

  return async (model) => {
    try {
      const { queued } = await client.models.download({ targets: [model] });
      if (queued.length > 0) {
        await downloads.refetch();
        await untilFetched(model);
      }
      return alive.value;
    } catch (error) {
      showToast(errorToast(error, w().web.features.compose.installFailed));
      return false;
    }
  };
}
