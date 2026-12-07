// The studio's shortlist of GGUF models and the small facts every repo row shares.

/** One curated repo: the studio's own shortlist, in the order the user sees it. */
export interface CuratedRepo {
  /** `<owner>/<repo>`, pinned by id (the revision comes from the API; a download is pinned to the commit seen). */
  readonly repo: string;
  /** The model family, for the SPA's grouping and the recommended profile. */
  readonly family: string;
}

/** The curated repos, best first: the list opens with them, marked «рекомендована». */
export const CURATED_REPOS: readonly CuratedRepo[] = [
  { repo: 'unsloth/Qwen3.5-4B-GGUF', family: 'qwen35' },
  { repo: 'unsloth/Qwen3.5-9B-GGUF', family: 'qwen35' },
  { repo: 'unsloth/gemma-4-E4B-it-GGUF', family: 'gemma4' },
  { repo: 'mistralai/Ministral-3-8B-Instruct-2512-GGUF', family: 'ministral3' },
  { repo: 'unsloth/gemma-4-E2B-it-GGUF', family: 'gemma4' },
  { repo: 'unsloth/Qwen3.5-2B-GGUF', family: 'qwen35' },
  { repo: 'unsloth/gemma-4-12b-it-GGUF', family: 'gemma4' },
];

/**
 * The quantisers and model makers the studio trusts. Their repos are asked for by name too, so the list never loses one, and
 * `isTrustedAuthor` marks them; every other author's repo lists all the same.
 */
export const ALLOWED_AUTHORS: readonly string[] = [
  'unsloth',
  'bartowski',
  'lmstudio-community',
  'ggml-org',
  'Qwen',
  'google',
  'mistralai',
];

/** How many of the most downloaded GGUF repos on Hugging Face the catalog lists besides the authors' and the shortlist; the wide search reaches past it. */
export const CATALOG_WINDOW = 1000;

/** Hugging Face ids are case-insensitive: every comparison here goes through this. */
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Whether the author is a trusted one (false for any other author: a mark on the row, not a reason to hide it). */
export function isTrustedAuthor(author: string): boolean {
  return ALLOWED_AUTHORS.some((allowed) => same(allowed, author));
}

/** The repo's place in the shortlist: `order` is its index (0 first), or `undefined` when it is not curated. */
export function curatedOf(repo: string): { order: number } | undefined {
  const order = CURATED_REPOS.findIndex((one) => same(one.repo, repo));
  return order < 0 ? undefined : { order };
}

/** The part of the list call's answer the usable-repo check reads. */
export interface ListedFacts {
  readonly siblings: readonly { readonly path: string }[];
  readonly gguf?: { readonly architecture?: string };
}

/**
 * Whether a listed repo belongs in the catalog: not a projector-only repo (`gguf.architecture` is `clip`) and, when the list
 * gives its files, with at least one `.gguf` among them. A list call that gives no files keeps the repo: the detail decides later.
 * A gated repo stays: it is listed, its download locked until a token is stored.
 */
export function isUsableRepo(repo: ListedFacts): boolean {
  if (repo.gguf?.architecture === 'clip') {
    return false;
  }
  return repo.siblings.length === 0 || repo.siblings.some((one) => /\.gguf$/i.test(one.path));
}

/** A repo of the list with the fields {@link orderRepos} sorts by. */
export interface OrderableRepo {
  readonly id: string;
  readonly downloads: number;
}

/** The repos as the catalog shows them: the shortlist first in its own order, then the rest by downloads, most first. */
export function orderRepos<T extends OrderableRepo>(repos: readonly T[]): T[] {
  const rank = (repo: T): number => curatedOf(repo.id)?.order ?? Number.POSITIVE_INFINITY;
  return repos
    .map((repo, index) => ({ repo, index }))
    .sort(
      (a, b) =>
        rank(a.repo) - rank(b.repo) || b.repo.downloads - a.repo.downloads || a.index - b.index,
    )
    .map((one) => one.repo);
}

/**
 * The size label of a model: the header's own (`4B`) when it has one, else the parameter count the list gave, written
 * as `8.2B` / `4B` from a billion and `600M` below (`undefined` without either).
 */
export function paramsLabel(
  sizeLabel: string | undefined,
  totalParams: number | undefined,
): string | undefined {
  if (sizeLabel !== undefined) {
    return sizeLabel;
  }
  if (totalParams === undefined || !(totalParams > 0)) {
    return undefined;
  }
  if (totalParams >= 1e9) {
    return `${String(Math.round(totalParams / 1e8) / 10)}B`;
  }
  return `${String(Math.max(1, Math.round(totalParams / 1e6)))}M`;
}
