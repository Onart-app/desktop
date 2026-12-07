import { useDownloadsRun } from '../entities/downloads/index.ts';
import { useLlmDownloadsStore } from '../entities/llm/index.ts';
import { w } from '../shared/i18n/index.ts';
import { useOffScreenToast } from './off-screen-toast.ts';

/**
 * What the app does about model downloads by itself (the app root calls it once): a model file that arrives is a row in
 * «Сповіщення» and, when the «Асистент» section is not on screen, the toast «Модель завантажено»; one that fails gets only the toast
 * «Завантаження не вдалося» (the downloads window keeps it), when the «Асистент» section is not on screen (on screen the
 * row says it — one feedback per event; a projector alone says nothing). A download never makes the model the helper. A file the
 * user stopped says nothing: the stop's own toast does.
 */
export function useLlmWatch(): void {
  const downloads = useLlmDownloadsStore();
  const run = useDownloadsRun();
  useOffScreenToast(
    () => downloads.downloaded.seq,
    'llm',
    () => w().web.app.llmDownloaded,
  );
  useOffScreenToast(
    () => run.failures.llm,
    'llm',
    () => w().common.downloadFailed,
    { row: false },
  );
}
