import { LlmHubSortSchema } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { countParts, modelsFetchFact, withLicense } from '../../shared/lib/index.ts';
import { fitMark } from '../../shared/ui/index.ts';
import { contextWord } from './size.ts';

import type { DetailFacts, FitCard } from '../../shared/lib/index.ts';
import type { HeadMark } from '../../shared/ui/index.ts';
import type { FitTier, LlmHubDetail, LlmHubSort, NotAssistant } from '@onart/contracts';

/** How the Hugging Face list is ordered: the studio's shortlist first, or by downloads, likes or creation, the biggest first. The studio sorts. */
export type HubSort = LlmHubSort;

/** Whether `value` is one of the sorts. */
export const isHubSort = (value: string): value is HubSort =>
  LlmHubSortSchema.safeParse(value).success;

/** The word of a model that loads but cannot chat. */
export const notAssistantWord = (kind: NotAssistant): string =>
  w().web.entities.llm.hub.notAssistant[kind];

/**
 * The one coloured icon of how a model runs here, by its name: a model that needs a newer engine says so («Потрібне оновлення рушія»), a model that loads but cannot chat says why («Не асистент: голос»),
 * any other one how it fits this PC («Швидко», «Повільно», «Не потягне»; `fitCard` has the numbers its hover draws). The words are the tooltips' only.
 */
export function runMarks(on: {
  fit: FitTier;
  fitHint?: string | undefined;
  /** The figures of the fit mark's card (`fitCard`); absent: the mark keeps its words. */
  fitCard?: FitCard | undefined;
  needsNewerEngine?: boolean | undefined;
  notAssistant?: NotAssistant | undefined;
}): HeadMark[] {
  if (on.needsNewerEngine === true) {
    return [
      {
        icon: 'engine-update',
        label: w().web.entities.llm.hub.needsEngine(w().web.shared.lib.hubWords.needsEngineMark),
        tone: 'warn',
      },
    ];
  }
  if (on.notAssistant !== undefined) {
    return [
      {
        icon: 'no-chat',
        label: w().web.entities.llm.hub.noChat(notAssistantWord(on.notAssistant)),
        tone: 'bad',
      },
    ];
  }
  return fitMark(on.fit, on.fitHint, on.fitCard);
}

/**
 * The status line of a Hugging Face answer as the parts of one `c-facts` line: «64 моделі | оновлено о 14:20», «Без мережі | список від
 * 12:05», «Hugging Face обмежив запити | до 14:25», «Не вдалося оновити | список від 12:05». A fresh answer with no `count` (a card) says
 * nothing of how many; an offline one with no data says nothing (the empty state does).
 */
export const fetchFact = modelsFetchFact;

/**
 * The facts of a page, the licence being what the page says: the author, the size label, «до 256k контексту», the architecture, «зір», «4,1 тис. завантажень»,
 * «120 вподобань» and the licence — a link when the repo gives one. The marks lead.
 */
export function detailFacts(detail: LlmHubDetail): DetailFacts {
  const parts: string[] = [];
  const marks = 0;
  parts.push(detail.author);
  if (detail.params !== undefined) {
    parts.push(detail.params);
  }
  if (detail.contextMax !== undefined && detail.contextMax > 0) {
    parts.push(w().web.entities.llm.hub.contextUpTo(contextWord(detail.contextMax)));
  }
  if (detail.architecture !== undefined) {
    parts.push(detail.architecture);
  }
  if (detail.vision === true) {
    parts.push(w().web.entities.llm.hub.vision);
  }
  // a card says the downloads before the likes
  parts.push(...countParts(detail).toReversed());
  return withLicense(parts, marks, {
    code: detail.license,
    kind: detail.licenseClass,
    link: detail.licenseLink,
  });
}
