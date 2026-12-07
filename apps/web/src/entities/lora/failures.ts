import { w } from '../../shared/i18n/index.ts';
import {
  detailGapLine,
  errorReason,
  failureLine,
  fileKey,
  HUB_DOWNLOAD_REFUSALS,
  KEY_WORDS,
  refusalData,
  refusalLine,
  sourceWords,
} from '../../shared/lib/index.ts';

import type { LoraDownloadEvent } from '@onart/contracts';

/** The last failure of a LoRA file: the downloader's slug and its raw message (only ever a hover). */
export type FileFailure = NonNullable<LoraDownloadEvent['error']>;

/**
 * The one fact line for a refused `loras.download`, read from the error's code and its typed `details.reason`, never from its
 * English message: «Не вистачає місця», «Тека моделей не задана», «Не підходить до моделі», «Незвичний шлях файлу», «Немає мережі»,
 * «Hugging Face обмежив запити», «На диску інша версія», «Потрібен токен Hugging Face», «Студія зупиняється»; «Бекенд не відповідає» for anything else. A token that Hugging Face refuses for
 * this account (`denied`) reads Hugging Face's own words when it gave any, else «Hugging Face не дав доступу»; a Civitai key it refuses reads «Ключ не підійшов».
 */
export function refusalOf(error: unknown): string {
  return (
    civitaiKeyRefused(error) ??
    sourceWords(error) ??
    refusalLine(error, {
      codes: {
        UNSUPPORTED_BY_MODEL: w().web.entities.lora.refusals.unsupported,
        NOT_FOUND: w().web.entities.lora.refusals.notFound,
      },
      reasons: HUB_DOWNLOAD_REFUSALS,
    })
  );
}

/** Why `loras.hubDetail` has nothing to show (nothing cached): the empty state's words and whether it is the network's. */
export function detailGap(error: unknown): { text: string; network: boolean } {
  return detailGapLine(error, w().web.entities.lora.refusals.noDetail);
}

/** The refusal of a Civitai file for its key (`details.source` `civitai`): «Ключ не підійшов» when the stored key was refused (`denied`), «Потрібен ключ Civitai» when the model is locked for want of one (`gated`); null for any other refusal. */
function civitaiKeyRefused(error: unknown): string | null {
  const data = refusalData(error);
  const reason = errorReason(error);
  if (
    typeof data !== 'object' ||
    data === null ||
    !('source' in data) ||
    data.source !== 'civitai'
  ) {
    return null;
  }
  return reason === 'denied'
    ? KEY_WORDS.civitai.refused
    : reason === 'gated'
      ? KEY_WORDS.civitai.lock
      : null;
}

/**
 * The line a page says when a download of one of its Civitai files ended in the key's refusal (`failures` holds the session's last failure of each file): «Ключ не підійшов»;
 * null for a Hugging Face repo, a failure of another kind or none. The press that queues the file again clears the failure, so the line goes with it.
 */
export function keyRefusal(
  repo: string,
  failures: Readonly<Record<string, FileFailure>>,
): string | null {
  const prefix = fileKey(repo, '');
  const denied = Object.entries(failures).find(
    ([key, failure]) => key.startsWith(prefix) && failure.reason === 'denied',
  );
  return denied === undefined ? null : failureLine('denied', repo);
}
