/**
 * The JavaScript half of the licence list: what `pnpm licenses list --prod --json` says of the production trees of what
 * ships (the server, the shell, the SPA and the workspace packages under them).
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { ThirdPartyUrlSchema } from '../../packages/contracts/src/third-party.ts';
import { pinnedPnpm } from '../build-installer/steps.ts';
import { run } from '../harness/common.ts';

import type { ThirdPartyPackage } from '../../packages/contracts/src/third-party.ts';

/** The apps whose production dependencies ship in the package. */
export const SHIPPED_APPS = ['server', 'shell', 'web'] as const;

/** The folders of `repoDir` whose production trees ship: the shipped apps, and the workspace packages and adapters the server is built from. */
const shippedDirs = (repoDir: string): string[] => [
  ...SHIPPED_APPS.map((app) => join(repoDir, 'apps', app)),
  ...['packages', 'adapters'].flatMap((group) =>
    readdirSync(join(repoDir, group), { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() && existsSync(join(repoDir, group, entry.name, 'package.json')),
      )
      .map((entry) => join(repoDir, group, entry.name)),
  ),
];

/** One package of `pnpm licenses list --json`. */
interface PnpmPackage {
  name: string;
  versions: string[];
  license: string;
  homepage?: string;
}

/** The workspace's own packages are the project, not third parties. */
const isOwn = (name: string): boolean => name.startsWith('@onart/');

/**
 * Merges the answers of several trees (`{ "<licence>": [package…] }` each) into one list: a package that is in more
 * than one tree, or twice in one with two versions, is one entry listing every version.
 */
export const mergePnpm = (
  answers: readonly Record<string, readonly PnpmPackage[]>[],
): ThirdPartyPackage[] => {
  const byName = new Map<string, { versions: Set<string>; license: string; url: string }>();
  for (const answer of answers) {
    for (const packages of Object.values(answer)) {
      for (const pkg of packages) {
        if (isOwn(pkg.name)) continue;
        const entry = byName.get(pkg.name) ?? {
          versions: new Set<string>(),
          license: pkg.license,
          url:
            pkg.homepage !== undefined && ThirdPartyUrlSchema.safeParse(pkg.homepage).success
              ? pkg.homepage
              : `https://www.npmjs.com/package/${pkg.name}`,
        };
        for (const version of pkg.versions) entry.versions.add(version);
        byName.set(pkg.name, entry);
      }
    }
  }
  return [...byName].map(([name, entry]) => ({
    name,
    version: [...entry.versions].sort().join(', '),
    license: entry.license,
    url: entry.url,
    source: 'npm',
  }));
};

/** Runs the pinned pnpm in each shipped folder of `repoDir` and merges what it lists. Throws when pnpm fails. */
export const readNpmPackages = (repoDir: string, corepackHome: string): ThirdPartyPackage[] => {
  const pnpm = pinnedPnpm(repoDir, corepackHome);
  const answers = shippedDirs(repoDir).map((cwd) => {
    const ran = run(pnpm, ['licenses', 'list', '--prod', '--json'], { cwd });
    if (ran.status !== 0) throw new Error(`pnpm licenses failed in ${cwd}: ${ran.stderr}`);
    return JSON.parse(ran.stdout) as Record<string, PnpmPackage[]>;
  });
  return mergePnpm(answers);
};
