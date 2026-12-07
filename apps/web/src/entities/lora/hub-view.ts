import { HUB_SORTS as SORT_IDS, HubSortSchema } from '@onart/contracts';

import { f, language, w } from '../../shared/i18n/index.ts';
import {
  countParts,
  counted,
  hubFetchFact,
  listCount,
  releaseFact,
  withLicense,
} from '../../shared/lib/index.ts';

import type { DetailFacts, HubFacts, ListTotal } from '../../shared/lib/index.ts';
import type { HubDetail, HubFetchState, HubRepo, HubSort as ContractSort } from '@onart/contracts';

/** How the Hugging Face list is ordered: by downloads, likes, creation or last change, newest and biggest first. The studio sorts. */
export type HubSort = ContractSort;

const sortLabel = (value: HubSort): string => {
  const t = w().web.entities.llm.shared;
  return {
    popular: t.popular,
    liked: t.liked,
    new: t.fresh,
    updated: w().web.entities.lora.hub.updated,
  }[value];
};

/** The sort cell's choices, in the order it lists them; a label is read at each access, so the list kept follows the language. */
export const HUB_SORTS: readonly { value: HubSort; label: string }[] = SORT_IDS.map((value) => ({
  value,
  get label() {
    return sortLabel(value);
  },
}));

/** Whether `value` is one of the sorts. */
export const isHubSort = (value: string): value is HubSort =>
  HubSortSchema.safeParse(value).success;

/** The words of a repo's row by the repo object: a list refetch keeps the object of a row that did not change (structural sharing), so its words are not built again. */
const FACTS = new WeakMap<HubRepo, { lang: string; facts: HubFacts }>();

/**
 * The words of a repo the page may say as one line (the card says its marks and tags as icons):
 * the author, «120 вподобань», «4,1 тис. завантажень» (a zero is left out) and «3 файли» (only when the repo has more than one).
 * The answer is remembered by the repo object (a row whose repo did not change keeps the same array, so it is not drawn
 * again); copy it before changing it.
 */
export function hubFacts(repo: HubRepo): HubFacts {
  const known = FACTS.get(repo);
  if (known?.lang === language.value) {
    return known.facts;
  }
  const parts: string[] = [];
  const marks = 0;
  parts.push(repo.author);
  parts.push(...countParts(repo));
  if (repo.fileCount > 1) {
    parts.push(counted(repo.fileCount, w().web.entities.lora.hub.files));
  }
  const facts = { parts, marks };
  FACTS.set(repo, { lang: language.value, facts });
  return facts;
}

/**
 * The status line of a Hugging Face answer, as the parts of one `c-facts` line: «133 LoRA | оновлено о 14:20», «Без мережі | список від 12:05»,
 * «Hugging Face обмежив запити | до 14:25», «Не вдалося оновити | список від 12:05». A fresh answer with no `count` (a detail) says nothing; an
 * offline one with no data says nothing (the empty state does). A time on another day than `now` is the date.
 */
export const fetchFact = (
  fetch: HubFetchState,
  now: Date,
  count?: number | ListTotal,
  hidden?: number,
): string[] =>
  hubFetchFact(
    fetch,
    now,
    count === undefined ? undefined : listCount(count, () => 'LoRA'),
    hidden,
  );

/**
 * The facts line of the detail: the release date first (the repo's creation, the date that sorts «Нові»), then `hubFacts`, «оновлено 3 жовт.» and
 * «ліцензія qwen-research».
 */
export function detailFacts(detail: HubDetail): DetailFacts {
  const { parts: rowParts, marks } = hubFacts(detail);
  const parts = [...rowParts];
  if (detail.lastModified !== undefined) {
    parts.push(
      w().web.entities.lora.hub.updatedOn(f().day(new Date(detail.lastModified).getTime())),
    );
  }
  const release = releaseFact(detail.createdAt);
  const facts = withLicense(parts, marks, {
    code: detail.license,
    kind: detail.licenseClass,
    link: detail.licenseLink,
  });
  return release === undefined ? facts : { ...facts, release };
}
