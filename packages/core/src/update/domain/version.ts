/** A version as semver reads it: the three numbers and the pre-release identifiers (none for a release). */
export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly pre: readonly string[];
}

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** Reads `1.2.3`, `v1.2.3`, `1.2.3-beta.1` and `1.2.3+build` (the build part is dropped); undefined for anything else. */
export const parseVersion = (text: string): Version | undefined => {
  const match = SEMVER.exec(text.trim());
  if (match === null) {
    return undefined;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] === undefined ? [] : match[4].split('.'),
  };
};

/** Whether the version is a pre-release (`1.2.3-beta.1`). */
export const isPrerelease = (version: Version): boolean => version.pre.length > 0;

const NUMERIC = /^\d+$/;

/** Semver's order of two pre-release identifiers: numbers by value and below words, words by letters. */
const compareIdentifier = (a: string, b: string): number => {
  const aNumber = NUMERIC.test(a);
  const bNumber = NUMERIC.test(b);
  if (aNumber && bNumber) {
    return Number(a) - Number(b);
  }
  if (aNumber !== bNumber) {
    return aNumber ? -1 : 1;
  }
  return a < b ? -1 : a > b ? 1 : 0;
};

/** Semver's precedence: negative when `a` is older than `b`, zero when equal, positive when newer. A release outranks its own pre-releases. */
export const compareVersions = (a: Version, b: Version): number => {
  const numbers = a.major - b.major || a.minor - b.minor || a.patch - b.patch;
  if (numbers !== 0) {
    return numbers;
  }
  if (a.pre.length === 0 || b.pre.length === 0) {
    return b.pre.length - a.pre.length;
  }
  const shared = Math.min(a.pre.length, b.pre.length);
  for (let index = 0; index < shared; index += 1) {
    const order = compareIdentifier(a.pre[index] ?? '', b.pre[index] ?? '');
    if (order !== 0) {
      return order;
    }
  }
  return a.pre.length - b.pre.length;
};
