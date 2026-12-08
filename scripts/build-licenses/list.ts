/**
 * The licence list: how the npm packages and the Python packages become `third-party.json`. The
 * only network call (PyPI) is injected, so the whole of it is pinned by a test.
 */
import { githubRepoOf, isUnsettledLicense, pypiLicense, pypiUrl } from './python.ts';
import { spdxId } from './spdx.ts';

import type { GithubRepo, LockedPackages, PypiInfo } from './python.ts';
import type {
  ThirdPartyList,
  ThirdPartyPackage,
} from '../../packages/contracts/src/third-party.ts';

/** How many PyPI requests run at once. */
const FETCH_AT_ONCE = 8;

/** Asks where a package's release is described (PyPI); undefined when nothing is known of it. */
export type PypiLookup = (name: string, version: string) => Promise<PypiInfo | undefined>;

/** Asks GitHub for the SPDX id of a repository's licence; undefined when it names none. */
export type GithubLookup = (repo: GithubRepo) => Promise<string | undefined>;

/** The entries sort by name (case-insensitive), npm before Python on a tie. */
const byName = (a: ThirdPartyPackage, b: ThirdPartyPackage): number =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.source.localeCompare(b.source);

/** The versions of a locked package as the list shows them: sorted, joined by «, ». */
const versionsOf = (versions: ReadonlySet<string>): string =>
  [...versions].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).join(', ');

/** A locked package to look up: its versions, and the entry the list on disk holds for those versions (a generic or unknown licence there is looked at again). */
interface ToAsk {
  readonly name: string;
  readonly versions: ReadonlySet<string>;
  readonly kept: ThirdPartyPackage | undefined;
}

/**
 * The licence of a package as PyPI describes it. A generic classifier or `Unknown` is asked of the GitHub repository the
 * package's links name: GitHub's SPDX id, when it gives one, replaces it.
 */
const licenseOf = async (info: PypiInfo, github: GithubLookup): Promise<string> => {
  const license = pypiLicense(info);
  const repo = isUnsettledLicense(license) ? githubRepoOf(info) : undefined;
  return (repo === undefined ? undefined : await github(repo)) ?? license;
};

/**
 * The Python packages of `locked` as entries. A package whose name and versions are already in `previous` keeps its entry,
 * so a build asks PyPI only for what a lock gained and for the entries whose licence is still a generic classifier or
 * `Unknown`; the rest are asked a few at a time, and a licence PyPI leaves unsettled is asked of the package's GitHub
 * repository (`github`, only when its links name one). A package PyPI does not know is `Unknown`, unless the list already
 * holds an entry of it.
 * @throws {Error} when PyPI cannot be reached for a package that is not in `previous`.
 */
export const pythonEntries = async (
  locked: LockedPackages,
  previous: readonly ThirdPartyPackage[],
  lookup: PypiLookup,
  github: GithubLookup = () => Promise.resolve(undefined),
): Promise<ThirdPartyPackage[]> => {
  const known = new Map(
    previous.filter((entry) => entry.source === 'python').map((entry) => [entry.name, entry]),
  );
  const entries: ThirdPartyPackage[] = [];
  const missing: ToAsk[] = [];
  for (const [name, versions] of locked) {
    const kept = known.get(name);
    const sameVersions = kept?.version === versionsOf(versions);
    if (sameVersions && !isUnsettledLicense(kept.license)) entries.push(kept);
    else missing.push({ name, versions, kept: sameVersions ? kept : undefined });
  }
  for (let start = 0; start < missing.length; start += FETCH_AT_ONCE) {
    const batch = missing.slice(start, start + FETCH_AT_ONCE);
    entries.push(
      ...(await Promise.all(
        batch.map(async ({ name, versions, kept }): Promise<ThirdPartyPackage> => {
          const newest = versionsOf(versions).split(', ').at(-1) ?? '';
          const info = await lookup(name, newest);
          if (info === undefined && kept !== undefined) return kept;
          return {
            name,
            version: versionsOf(versions),
            license: info === undefined ? 'Unknown' : await licenseOf(info, github),
            url: pypiUrl(name, info ?? {}),
            source: 'python',
          };
        }),
      )),
    );
  }
  return entries;
};

/**
 * The programs and assets the installer ships beside the studio as they are (not through a dependency tree): the logos of «Агент»'s tools (Simple Icons' marks, CC0, and Lobe Icons' where Simple Icons has none, MIT, which also draws the marks of the image services; Runware's and Higgsfield's marks are the ones their sites publish; the brands' marks stay their owners'), and uv, which runs the engine's
 * install from `resources/uv` with its licence texts, and the Visual C++ runtime's three DLLs in `resources/vc`. The version is the one the bundle script pins.
 */
export const BUNDLED_TOOLS: readonly ThirdPartyPackage[] = [
  {
    name: 'uv',
    version: '0.13.7',
    license: 'MIT OR Apache-2.0',
    url: 'https://github.com/astral-sh/uv',
    source: 'bundled',
  },
  {
    name: 'Microsoft Visual C++ runtime (msvcp140, vcruntime140)',
    version: '14',
    license: 'Microsoft Visual C++ Redistributable terms',
    url: 'https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist',
    source: 'bundled',
  },
  {
    name: 'Simple Icons (agent tool logos)',
    version: '16.37.0',
    license: 'CC0-1.0',
    url: 'https://simpleicons.org',
    source: 'bundled',
  },
  {
    name: 'Lobe Icons (logos Simple Icons lacks: agent tools, the image services’ marks)',
    version: '1.102.0',
    license: 'MIT',
    url: 'https://github.com/lobehub/lobe-icons',
    source: 'bundled',
  },
  {
    name: 'nobg (FeyNobg cut-out model code, ported into the engine’s node pack)',
    version: '0.3.2',
    license: 'Apache-2.0',
    url: 'https://github.com/feyninc/nobg',
    source: 'bundled',
  },
];

/** The whole list: the packages of both trees and the `bundled` programs sorted by name with their licences as SPDX ids where the name has one reading. */
export const assembleList = (
  npm: readonly ThirdPartyPackage[],
  python: readonly ThirdPartyPackage[],
  bundled: readonly ThirdPartyPackage[] = [],
): ThirdPartyList => ({
  packages: [...npm, ...python, ...bundled]
    .map((entry) => ({ ...entry, license: spdxId(entry.license) }))
    .sort(byName),
});

/** The file's text: two-space JSON and a closing newline, so a rebuild of the same trees is byte for byte the same file. */
export const listText = (list: ThirdPartyList): string => `${JSON.stringify(list, null, 2)}\n`;

/** What a list lacks of these locks (a package, or one at another version), as `name@version`; empty when it covers them all. */
export const missingFrom = (list: ThirdPartyList, locked: LockedPackages): string[] => {
  const have = new Map(
    list.packages
      .filter((entry) => entry.source === 'python')
      .map((entry) => [entry.name, entry.version]),
  );
  return [...locked]
    .filter(([name, versions]) => have.get(name) !== versionsOf(versions))
    .map(([name, versions]) => `${name}@${versionsOf(versions)}`);
};
