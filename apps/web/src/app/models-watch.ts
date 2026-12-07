import { useActiveDownloads, useDownloadsRun } from '../entities/downloads/index.ts';
import { useModelDownloadsStore } from '../entities/model-files/index.ts';
import { w } from '../shared/i18n/index.ts';
import { useOffScreenToast } from './off-screen-toast.ts';

/**
 * What the app does about the model downloads by itself (the app root calls it once): a run that ends with every file downloaded
 * is a row in «Сповіщення» and, when the «Моделі» section is not on screen, the toast «Моделі завантажено» (on screen the state
 * line «Усі файли на місці» is the feedback); a file that fails gets only the toast «Завантаження не вдалося» (the downloads window keeps it). The run's end counts only when no file of the models
 * is still on the chain: after a reload in the middle of a run the store knows the file now running alone, and each file's end
 * would look like the run's.
 */
export function useModelsWatch(): void {
  const downloads = useModelDownloadsStore();
  const run = useDownloadsRun();
  const active = useActiveDownloads();
  useOffScreenToast(
    () => downloads.drained.seq,
    'models',
    () => w().web.app.modelsDownloaded,
    {
      when: () => !(active.data.value?.downloads ?? []).some((file) => file.catalog === 'models'),
    },
  );
  useOffScreenToast(
    () => run.failures.models,
    'models',
    () => w().common.downloadFailed,
    { row: false },
  );
}
