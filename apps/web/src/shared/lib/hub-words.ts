import { f, w } from '../i18n/index.ts';
import { LOCAL_MAKER, providerOfRepo } from '@onart/contracts';

import { clockText, dayText } from './format.ts';
import { licenseOf } from './license.ts';
import { liveWords } from './live-words.ts';
import { modelNoun } from './plural.ts';
import { errorCode, errorReason } from './refusals.ts';

import type { LicenseClass, LicenseFact } from './license.ts';
import type { HubFetchState, SourceKeyName } from '@onart/contracts';

// The words both Hugging Face catalogs (the «LoRA» and «Асистент» sections) say the same way.

/** Case, diacritics, spaces and punctuation do not matter to a search: «Café» finds «cafe», «ink wash» finds «ink-wash». */
export const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .replaceAll(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();

/** The longest narrowing text a hub list takes (`narrow` of `llm.hubList` and `loras.hubList`). */
const NARROW_MAX = 60;

/** The fewest letters of the own-file word that narrow by its id: fewer would catch the rows of every name that holds them. */
const OWN_PART_MIN = 3;

/**
 * The text a hub list is narrowed by: what the user typed, trimmed and cut to what the studio takes. The studio names the model files of his
 * own by an id (`LOCAL_MAKER`), so a part of the word his language gives them (three letters or more, folded) narrows by the id and finds them.
 */
export const narrowOf = (typed: string): string => {
  const text = typed.trim().slice(0, NARROW_MAX);
  const folded = fold(text);
  return folded.length >= OWN_PART_MIN &&
    fold(w().web.shared.lib.catalogQuery.localProvider).includes(folded)
    ? LOCAL_MAKER
    : text;
};

const words = () => w().web.shared.lib.hubWords;

/** A figure of a card's first line: «48», «1,2 тис.», «3,4 млн». */
export const compactCount = (count: number): string =>
  count < 1000 ? String(count) : f().compact(count);

/** A count of a card's first line as a word, `word` being the tree's function of the number («120 вподобань»); a thousand and more reads compact («4,1 тис.»). */
export const counted = (count: number, word: (n: number, shown: string) => string): string =>
  word(count, compactCount(count));

/** How many a list holds (`n`) and, under «Лише встановлені», how many it holds without it (`whole`). */
export interface ListTotal {
  n: number;
  whole?: number | undefined;
}

/**
 * A catalog's count line: «64 моделі», and with «Лише встановлені» on (`whole` known: the total of the same query without it) «5 з 90 моделей».
 * `count` is a plain number or the pair; `noun` is the tree's function of the number for the catalog's noun.
 */
export const listCount = (count: number | ListTotal, noun: (k: number) => string): string => {
  const { n, whole } = typeof count === 'number' ? { n: count, whole: undefined } : count;
  return whole === undefined ? `${String(n)} ${noun(n)}` : words().countOf(n, whole, noun);
};

const sameDay = (a: Date, b: Date): boolean => a.toDateString() === b.toDateString();

/** «14:20» on `now`'s day, else «3 жовт.»; `at` is the preposition before a clock («о 14:20»). */
function stamp(iso: string, now: Date): string {
  const date = new Date(iso);
  return sameDay(date, now) ? clockText(date.getTime()) : dayText(date.getTime());
}

/** «оновлено о 14:20» on `now`'s day, else «оновлено 3 жовт.»: when a fresh answer came. */
function updatedFact(iso: string, now: Date): string {
  const date = new Date(iso);
  return sameDay(date, now)
    ? words().updatedToday(clockText(date.getTime()))
    : words().updatedOn(dayText(date.getTime()));
}

/** «приховано 12»: how many rows the filters keep out of the list; nothing when none. */
export const hiddenFact = (hidden: number): string[] =>
  hidden > 0 ? [words().hidden(String(hidden))] : [];

/**
 * The status line of a Hugging Face answer, as the parts of one `c-facts` line: «133 LoRA | оновлено о 14:20», «Без мережі | список від
 * 12:05», «Hugging Face обмежив запити | до 14:25», «Не вдалося оновити | список від 12:05». A fresh answer with no `count` (the words
 * of how many, e.g. «64 моделі»; a card) says nothing of it; an offline one with no data says nothing (the empty state does). `hidden`, the
 * rows the filters keep out, follows the count as «приховано 12» when there are any. A time on another day than `now` is the date.
 */
export function hubFetchFact(
  fetch: HubFetchState,
  now: Date,
  count?: string,
  hidden = 0,
): string[] {
  const { fetchedAt, retryAt } = fetch;
  const from = fetchedAt === undefined ? [] : [words().listFrom(stamp(fetchedAt, now))];
  switch (fetch.state) {
    case 'fresh':
      return [
        ...(count === undefined ? [] : [count]),
        ...(count === undefined ? [] : hiddenFact(hidden)),
        ...(fetchedAt === undefined ? [] : [updatedFact(fetchedAt, now)]),
      ];
    case 'offline':
      return fetchedAt === undefined ? [] : [words().noNetwork, ...from];
    case 'rate-limited':
      return [
        words().rateLimited,
        ...(retryAt === undefined ? [] : [words().until(stamp(retryAt, now))]),
      ];
    case 'failed':
      return [words().updateFailed, ...from];
  }
}
/** {@link hubFetchFact} of a list of models: the count says «64 моделі», or «5 з 90 моделей» under «Лише встановлені». */ export const modelsFetchFact =
  (fetch: HubFetchState, now: Date, count?: number | ListTotal, hidden?: number): string[] =>
    hubFetchFact(fetch, now, count === undefined ? undefined : listCount(count, modelNoun), hidden);

/** «120 вподобань» and «4,1 тис. завантажень» of a repo; a zero is left out. */
export function countParts(repo: { likes: number; downloads: number }): string[] {
  return [
    ...(repo.likes > 0 ? [counted(repo.likes, words().likes)] : []),
    ...(repo.downloads > 0 ? [counted(repo.downloads, words().downloads)] : []),
  ];
}

/** The facts of a repo, and how many leading ones are marks (the secondary tone: «Правка», «18+», «рекомендована»). */
export interface HubFacts {
  parts: string[];
  marks: number;
}

/** The release date of a model as a fact of its card: its words and its tooltip. */
export interface ReleaseFact {
  /** «3 жовт. 2026». */
  text: string;
  /** «Дата релізу: 3 жовтня 2026 р.» */
  hint: string;
}

/**
 * The release date as a fact: `value` is a day (`2026-09-14`, a manifest's `catalog.date`) or a timestamp (a Hugging Face repo's creation), read as UTC either way so
 * every device says the same day. `undefined` when there is no date or it is not one.
 */
export function releaseFact(value: string | undefined): ReleaseFact | undefined {
  const at = value === undefined ? Number.NaN : Date.parse(value);
  if (Number.isNaN(at)) {
    return undefined;
  }
  return {
    text: f().releaseShort(at),
    hint: words().releaseHint(f().releaseLong(at)),
  };
}

/** The facts of a card's head: the row's, the release date and the licence (a link when the repo gives one). */
export interface DetailFacts extends HubFacts {
  /** When the model came out, with its icon at the head of the line; absent without a date. */
  release?: ReleaseFact | undefined;
  /** The licence: its word and tooltip, and the page to read it on when the repo has one; null when the repo names none. */
  license: LicenseFact | null;
}

/**
 * `parts` with the repo's licence beside them: what it allows in one word (`kind`, the class the studio judged), its code in the tooltip and, when the
 * repo gives its page (`link`), the way to read it; nothing when it names no licence.
 */
export function withLicense(
  parts: string[],
  marks: number,
  licence: { code: string | undefined; kind: LicenseClass | undefined; link: string | undefined },
): DetailFacts {
  return { parts, marks, license: licenseOf(licence.code, licence.kind, licence.link) };
}

/**
 * The line for a file that failed with `reason`; «Не вдалося завантажити» for a slug this app does not know. Given the file's `repo`, a refusal (`denied`) of a Civitai file
 * is the key's: «Ключ не підійшов». A file refused for want of a key (`gated`) says which one it needs: «Потрібен ключ Civitai», «Потрібен токен Hugging Face».
 */
export function failureLine(reason: string, repo?: string): string {
  if (reason === 'gated') {
    return KEY_WORDS[repo === undefined ? 'huggingface' : providerOfRepo(repo)].lock;
  }
  if (reason === 'denied' && repo !== undefined && providerOfRepo(repo) === 'civitai') {
    return KEY_WORDS.civitai.refused;
  }
  const lines = words().failure;
  return Object.hasOwn(lines, reason)
    ? (lines[reason] ?? w().common.couldNotLoad)
    : w().common.couldNotLoad;
}

/**
 * Why a download of any catalog was refused, by the typed `details.reason`, in the words of the fact line under the status line. The
 * «LoRA» and «Асистент» tables spread it and add their own; the «Моделі зображень» refusal reads its `no-model-root` word from it.
 */
export const HUB_DOWNLOAD_REFUSALS = liveWords(() => words().refusals);

/** The key of a file in the failures: the repo and the path inside it. */
export const fileKey = (repo: string, path: string): string => `${repo}\u0000${path}`;

/** The key of a model file in the failures and the run: `target/role/variant` (a post-processing file has no variant: `target/role`). */
export const modelFileKey = (target: string, role: string, variant?: string): string =>
  variant === undefined ? `${target}/${role}` : `${target}/${role}/${variant}`;

/**
 * Why a card's query has nothing to show (nothing cached), as the empty state's words and whether it is the network's: «Немає мережі»,
 * «Hugging Face обмежив запити» (both the network's), «Потрібен токен Hugging Face» when the catalog says so (`gated`), else `nothing` («Моделі немає»).
 */
export function detailGapLine(
  error: unknown,
  nothing: string,
  gated = false,
): { text: string; network: boolean } {
  const reason = errorCode(error) === 'CONFLICT' ? errorReason(error) : null;
  if (reason === 'offline') {
    return { text: HUB_DOWNLOAD_REFUSALS.offline, network: true };
  }
  if (reason === 'rate-limited') {
    return { text: words().rateLimited, network: true };
  }
  if (gated && reason === 'gated') {
    return { text: KEY_WORDS.huggingface.lock, network: false };
  }
  return { text: nothing, network: false };
}

/** The words of one source's key or token, said the same way on a list's lock, a page's row and the keys page (a key is an option). */
export interface KeyWords {
  /** The source's name. */
  source: string;
  /** The tooltip of a download locked for want of the key: «Потрібен ключ Civitai». */
  lock: string;
  /** The row by a page's download: «Щоб завантажити, потрібен токен Hugging Face»; Civitai is tried without a key, so its row says so. */
  need: string;
  /** The link where a key is made: «Створити ключ». */
  make: string;
  /** The button that opens the keys page at the cell: «Додати ключ». */
  add: string;
  /** The cell's title on the keys page. */
  cell: string;
  /** What the cell says when the source refuses the typed key: «Токен не підійшов». */
  refused: string;
}

/** The source each key is the key of, as its cell and its page name it (a name, not a word to translate). */
const KEY_SOURCES: Readonly<Record<SourceKeyName, string>> = {
  huggingface: 'Hugging Face',
  civitai: 'Civitai',
};

/** The address where each source's key is made. */
export const KEY_URLS: Readonly<Record<SourceKeyName, string>> = {
  huggingface: 'https://huggingface.co/settings/tokens',
  civitai: 'https://civitai.com/user/account',
};

/** The words of one source's key, read from the tree when asked. */
function keyWordsOf(name: SourceKeyName): KeyWords {
  // a spread would read every word now: the getters keep the table following the language
  const live = liveWords(() => words().keys[name]);
  return Object.defineProperty(live, 'source', {
    value: KEY_SOURCES[name],
    enumerable: true,
  }) as unknown as KeyWords;
}

/** The words of each source that takes a key or a token. */
export const KEY_WORDS: Readonly<Record<SourceKeyName, KeyWords>> = {
  huggingface: keyWordsOf('huggingface'),
  civitai: keyWordsOf('civitai'),
};

/** The row's line: the sources whose key is stored, named («Hugging Face, Civitai»), else «Не додано». */
export function storedKeysLine(stored: readonly SourceKeyName[]): string {
  return stored.length === 0
    ? words().noKeysStored
    : stored.map((name) => KEY_WORDS[name].source).join(', ');
}
