import { parseHelperId } from '@onart/contracts';
import { watch } from 'vue';

import { useDismissedFailures } from '../entities/downloads/index.ts';
import { useHelperDownloadsStore } from '../entities/helpers/index.ts';
import { useLlmDownloadsStore } from '../entities/llm/index.ts';
import { useLoraDownloadsStore } from '../entities/lora/index.ts';
import { useModelDownloadsStore } from '../entities/model-files/index.ts';
import { fileKey, modelFileKey } from '../shared/lib/index.ts';

import type { DownloadFileRef } from '@onart/contracts';

/** Drops the failure of `file` from the notes of its catalog. */
function forgetFailure(file: DownloadFileRef): void {
  switch (file.catalog) {
    case 'models':
      useModelDownloadsStore().forget(modelFileKey(file.target, file.role, file.variant));
      break;
    case 'loras':
      useLoraDownloadsStore().forget(fileKey(file.repo, file.path));
      break;
    case 'llm':
      useLlmDownloadsStore().forget(fileKey(file.repo, file.path));
      break;
    case 'helpers':
      useHelperDownloadsStore().forget(fileKey(file.id, parseHelperId(file.id).file));
      break;
  }
}

/**
 * What the app does when a failed download is dismissed anywhere, say in the top bar's downloads window (the app root calls it once):
 * the file's failure leaves the notes of its catalog (the notes the rows of «Моделі зображень», «LoRA», «Асистент» and «Допоміжні моделі»
 * read), so no row keeps saying «не вдалося» for a failure the studio no longer lists.
 */
export function useDismissedWatch(): void {
  const dismissed = useDismissedFailures();
  watch(
    () => dismissed.seq,
    () => {
      dismissed.files.forEach(forgetFailure);
    },
  );
}
