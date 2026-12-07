/**
 * The Python half of the licence list: the packages of the engine's lock files and what PyPI says of each one's
 * licence. The parsing and the reading of PyPI's answer are pure; `fetchPypi` is the one network call.
 */
import { ThirdPartyUrlSchema } from '../../packages/contracts/src/third-party.ts';

import { exactSpdxId } from './spdx.ts';

/** The package names a lock holds, each with the versions it pins (local build tags such as `+cu130` cut off). */
export type LockedPackages = Map<string, Set<string>>;

/** The lowercase, dash-joined form PyPI treats as one name (`Pillow`, `pillow`, `typing_extensions` → `typing-extensions`). */
const pypiName = (name: string): string => name.toLowerCase().replaceAll(/[-_.]+/g, '-');

/**
 * Adds the pins of one lock file (`name==version \` lines, which a marker or hashes may follow) to `into`. A pin with a
 * local tag (`2.10.0+cu130`) counts as its public version: the tag only names the build of the same release.
 */
export const readLock = (lockText: string, into: LockedPackages = new Map()): LockedPackages => {
  for (const line of lockText.split(/\r?\n/)) {
    const match = /^([A-Za-z0-9][A-Za-z0-9._-]*)==([^\s;\\+]+)/.exec(line);
    if (match?.[1] === undefined || match[2] === undefined) continue;
    const name = pypiName(match[1]);
    const versions = into.get(name) ?? new Set<string>();
    versions.add(match[2]);
    into.set(name, versions);
  }
  return into;
};

/** The fields of PyPI's JSON `info` this list reads. */
export interface PypiInfo {
  license?: string | null;
  license_expression?: string | null;
  classifiers?: string[] | null;
  home_page?: string | null;
  project_urls?: Record<string, string> | null;
  package_url?: string | null;
}

/**
 * The classifiers that name a family of licences, not one: they say no version and no clause. A package that carries one
 * keeps it only when nothing in its metadata is exact.
 */
const GENERIC_CLASSIFIERS: ReadonlySet<string> = new Set([
  'Apache Software License',
  'BSD License',
]);

/** Whether `license` is a row that a fresh look at its package or its source repository may make exact: a generic classifier, or `Unknown`. */
export const isUnsettledLicense = (license: string): boolean =>
  GENERIC_CLASSIFIERS.has(license) || license === 'Unknown';

/** The licence expression of a package; undefined when it is absent or blank. */
const expressionOf = (info: PypiInfo): string | undefined => {
  const expression = info.license_expression?.trim();
  return expression === undefined || expression === '' ? undefined : expression;
};

/** The licence classifiers of a package as one name (`A / B` for several); undefined when it has none. */
const classifiedLicense = (info: PypiInfo): string | undefined => {
  const names = (info.classifiers ?? [])
    .filter((classifier) => classifier.startsWith('License ::'))
    .map((classifier) => classifier.split(' :: ').at(-1) ?? '')
    .filter((name) => name !== '' && name !== 'License' && !/^OSI Approved$/.test(name));
  return names.length > 0 ? names.join(' / ') : undefined;
};

/** The `license` field when it is a short name on one line; undefined when it is empty, `UNKNOWN` or a licence text. */
const oneLineField = (info: PypiInfo): string | undefined => {
  const field = info.license?.trim() ?? '';
  return field !== '' && field.length <= 80 && !field.includes('\n') && field !== 'UNKNOWN'
    ? field
    : undefined;
};

/**
 * The licence a package declares: its expression, else its `license` field when that names one licence exactly (an SPDX id
 * or a known name), else its licence classifier(s) (a generic one is the last of them to be believed), else a one-line
 * `license` field; `Unknown` when none.
 */
export const pypiLicense = (info: PypiInfo): string =>
  expressionOf(info) ??
  exactSpdxId(info.license ?? '') ??
  classifiedLicense(info) ??
  oneLineField(info) ??
  'Unknown';

/** The page of a package: its home page or source link, else its page on PyPI. */
export const pypiUrl = (name: string, info: PypiInfo): string => {
  const urls = info.project_urls ?? {};
  const wanted = ['homepage', 'home', 'source', 'repository', 'source code', 'github'];
  for (const key of wanted) {
    const found = Object.entries(urls).find(([label]) => label.toLowerCase() === key)?.[1];
    if (found !== undefined && ThirdPartyUrlSchema.safeParse(found).success) return found;
  }
  const home = info.home_page ?? '';
  if (ThirdPartyUrlSchema.safeParse(home).success) return home;
  return `https://pypi.org/project/${name}/`;
};

/** How long one call to PyPI or GitHub may take before the build gives it up. */
const LOOKUP_TIMEOUT_MS = 30_000;

/** Gets one release's metadata from PyPI (the package's latest when that release is gone); undefined when PyPI has neither. */
export const fetchPypi = async (name: string, version: string): Promise<PypiInfo | undefined> => {
  for (const path of [`${name}/${version}`, name]) {
    const response = await fetch(`https://pypi.org/pypi/${path}/json`, {
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`PyPI answered ${String(response.status)} for ${path}`);
    return ((await response.json()) as { info: PypiInfo }).info;
  }
  return undefined;
};

/** A GitHub repository a package's links name. */
export interface GithubRepo {
  readonly owner: string;
  readonly repo: string;
}

/** A repository page of GitHub (`github.com/<owner>/<repo>`), whatever follows the repo name. */
const GITHUB_REPO = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)/i;

/** Paths of github.com that are not a user's or an organisation's repositories. */
const GITHUB_NOT_OWNERS: ReadonlySet<string> = new Set(['sponsors', 'orgs', 'features', 'topics']);

/** The repository one link names; undefined when the link is not a repository page. */
const repoOf = (link: string): GithubRepo | undefined => {
  const found = GITHUB_REPO.exec(link.trim());
  const owner = found?.[1];
  const repo = found?.[2]?.replace(/\.git$/i, '');
  if (owner === undefined || repo === undefined || repo === '') return undefined;
  return GITHUB_NOT_OWNERS.has(owner.toLowerCase()) ? undefined : { owner, repo };
};

/** The labels of a package's own source links, the first to be believed. */
const SOURCE_LABELS: readonly string[] = [
  'source',
  'source code',
  'repository',
  'github',
  'homepage',
  'home',
];

/**
 * The GitHub repository the project links of a package name: a source link first, then the home page, then any other
 * link; undefined when none of them is a repository page.
 */
export const githubRepoOf = (info: PypiInfo): GithubRepo | undefined => {
  const urls = Object.entries(info.project_urls ?? {});
  const labelled = SOURCE_LABELS.flatMap((label) =>
    urls.filter(([name]) => name.toLowerCase() === label).map(([, link]) => link),
  );
  const links = [...labelled, info.home_page ?? '', ...urls.map(([, link]) => link)];
  for (const link of links) {
    const repo = repoOf(link);
    if (repo !== undefined) return repo;
  }
  return undefined;
};

/** The SPDX id of GitHub's licence answer (`license.spdx_id`); undefined when it is absent, `NOASSERTION` or not an id. */
export const githubSpdxId = (answer: unknown): string | undefined => {
  const id = (answer as { license?: { spdx_id?: unknown } | null } | null)?.license?.spdx_id;
  return typeof id === 'string' && id !== 'NOASSERTION' && /^[A-Za-z0-9.+-]+$/.test(id)
    ? id
    : undefined;
};

/**
 * Asks GitHub (unauthenticated) which licence a repository holds; undefined when GitHub does not know the repository,
 * names no id, or cannot be reached: the row then keeps what it has.
 */
export const fetchGithubLicense = async (repo: GithubRepo): Promise<string | undefined> => {
  try {
    const response = await fetch(
      `https://api.github.com/repos/${repo.owner}/${repo.repo}/license`,
      {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'onart-build-licenses' },
        signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      },
    );
    return response.ok ? githubSpdxId(await response.json()) : undefined;
  } catch {
    // an unreachable GitHub (offline, a timeout) leaves the row as it is
    return undefined;
  }
};
