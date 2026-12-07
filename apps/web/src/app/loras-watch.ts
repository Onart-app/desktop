import { useDownloadsRun } from '../entities/downloads/index.ts';
import { useLoraDownloadsStore } from '../entities/lora/index.ts';
import { w } from '../shared/i18n/index.ts';
import { useOffScreenToast } from './off-screen-toast.ts';

/**
 * What the app does about LoRA downloads by itself (the app root calls it once): a file that arrives is a row in
 * «Сповіщення» and, when the «LoRA» section is not on screen, the toast «LoRA завантажено»; one that fails gets only the toast
 * «Завантаження не вдалося» (the downloads window keeps it), when the «LoRA» section is not on screen (on screen the row
 * says it — one feedback per event). A file the user stopped says nothing: the stop's own toast does.
 */
export function useLorasWatch(): void {
  const downloads = useLoraDownloadsStore();
  const run = useDownloadsRun();
  useOffScreenToast(
    () => downloads.downloaded.seq,
    'loras',
    () => w().web.app.loraDownloaded,
  );
  useOffScreenToast(
    () => run.failures.loras,
    'loras',
    () => w().common.downloadFailed,
    { row: false },
  );
}
