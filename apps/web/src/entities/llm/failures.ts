import { w } from '../../shared/i18n/index.ts';
import {
  detailGapLine,
  HUB_DOWNLOAD_REFUSALS,
  refusalLine,
  sourceWords,
} from '../../shared/lib/index.ts';

import type { LlmDownloadEvent, LlmStartFailure } from '@onart/contracts';

/** The last failure of a model file: the downloader's slug and its raw message (only ever a hover). */
export type FileFailure = NonNullable<LlmDownloadEvent['error']>;

/** The one line for a failed start; «Не запустилася» when the studio gave no reason. */
export const startFailureWord = (reason: LlmStartFailure | undefined): string => {
  const words: Readonly<Record<LlmStartFailure, string>> = w().web.entities.llm.startFailures;
  return words[reason ?? 'other'];
};

/** Why `llm.download` refused, in the words of the fact line under the status line. */
const refusals = (): Readonly<Record<string, string>> => ({
  split: w().web.entities.llm.refusals.split,
  ...HUB_DOWNLOAD_REFUSALS,
});

/**
 * The one fact line for a refused `llm.download`, read from the error's code and its typed `details.reason`, never from its
 * English message: «Не вистачає місця», «Тека моделей не задана», «У репозиторії бракує частини файлу», «Немає мережі», «Потрібен токен Hugging Face» (`gated`), …;
 * «Бекенд не відповідає» for anything else. A token that Hugging Face refuses for this account (`denied`) reads Hugging Face's own words when it gave any, else «Hugging Face не дав доступу».
 */
export function refusalOf(error: unknown): string {
  return (
    sourceWords(error) ??
    refusalLine(error, {
      codes: { NOT_FOUND: w().web.entities.llm.refusals.notFound },
      reasons: refusals(),
    })
  );
}

/** Why `llm.hubDetail` has nothing to show (nothing cached): the empty state's words and whether it is the network's. */
export function detailGap(error: unknown): { text: string; network: boolean } {
  return detailGapLine(error, w().web.entities.llm.refusals.noDetail, true);
}
