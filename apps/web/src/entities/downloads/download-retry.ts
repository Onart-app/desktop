import { useStudioApi } from '../../shared/api/index.ts';
import { HUB_DOWNLOAD_REFUSALS, refusalLine } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import { ownFileOf } from './downloads-model.ts';
import { queueAgain } from './queue-again.ts';

import type { QueueAgain } from './queue-again.ts';
import type { ActDownloadKind, DownloadLeftover, FailedDownload } from '@onart/contracts';

/** A file the studio lists as ended without its file: a failure, or the `.part` of a stopped download. */
export type EndedFile = FailedDownload | DownloadLeftover;

/** An ended file of a catalog; an act's file is no such: its act runs again (`useActRetry`). */
export type CatalogEndedFile = Exclude<EndedFile, { catalog: ActDownloadKind }>;

/** Whether an ended file is an act's, which the act's own retry fetches again. */
export const isActEnded = (file: EndedFile): file is Exclude<EndedFile, CatalogEndedFile> =>
  'label' in file;

/** What queues one ended file again. */
function againOf(file: CatalogEndedFile): QueueAgain {
  if (file.catalog === 'models') {
    return {
      catalog: 'models',
      files: [{ target: file.target, role: file.role, variant: file.variant }],
    };
  }
  return ownFileOf(file);
}

/**
 * Whether an ended file can be queued again: a model's file and a GGUF always can; a LoRA only while the studio still knows which
 * adapter it was queued for (`model`).
 */
export function canRetry(file: EndedFile): boolean {
  return file.catalog !== 'loras' || file.model !== undefined;
}

/**
 * Queues an ended file again, through the call of its catalog (the same `*.download` the catalogs' own buttons make; a `.part` resumes,
 * so this is also «Продовжити» of a leftover); the `queued` event takes the file off the ended list. A refusal is told in a toast in the
 * catalogs' words («Не вистачає місця», «Немає мережі»…). Call it in `setup`.
 */
export function useDownloadRetry() {
  const { client } = useStudioApi();

  /** Tries `file` again. */
  async function retry(file: CatalogEndedFile): Promise<void> {
    try {
      await queueAgain(client, againOf(file));
    } catch (error) {
      showToast({
        text: refusalLine(error, { codes: {}, reasons: HUB_DOWNLOAD_REFUSALS }),
        failed: true,
      });
    }
  }

  return { retry };
}
