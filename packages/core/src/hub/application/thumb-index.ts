import { createHash } from 'node:crypto';

/** The keys of pictures the studio has agreed to serve: the only URLs `GET /hub/images/<key>` may fetch. */
export interface ThumbIndex {
  /**
   * Registers a picture URL and returns its key: the first 32 hex of sha256(url). The same URL gives the same key. With `scope` (the
   * list a build shows rows of) the picture is held for that list until {@link ThumbIndex.keep} says which of its pictures stay;
   * without one it is held among the latest two thousand such pictures.
   */
  register(url: string, scope?: string): string;
  /** The URL registered under `key`, or `undefined`: a key nobody registered is not an open proxy. */
  urlOf(key: string): string | undefined;
  /** Ends a build of the list `scope`: its pictures are exactly `keys`, the ones the build registered before and no longer shows go. */
  keep(scope: string, keys: Iterable<string>): void;
}

/**
 * How many pictures registered without a scope (a card's, a README's, an author's) the index holds: the pages a person opens in a
 * session. The oldest go first; a picture of an open card is registered again by the next call that shows it.
 */
const PINNED_PICTURES = 2_000;

/**
 * How many lists' builds the index holds the pictures of: each catalog's build memo keeps four lists and three catalogs build
 * rows, so the last build of each of them stays and an older list's pictures go.
 */
const BUILDS_KEPT = 12;

/** An in-memory index; the list and detail calls register what they show, so a restart forgets nothing it needs. */
export function makeThumbIndex(): ThumbIndex {
  const pinned = new Map<string, string>();
  const builds = new Map<string, Map<string, string>>();

  /** The pictures of the build `scope`, made when new; the oldest build goes beyond `BUILDS_KEPT`. */
  const buildOf = (scope: string): Map<string, string> => {
    const held = builds.get(scope) ?? new Map<string, string>();
    builds.delete(scope);
    builds.set(scope, held);
    for (const oldest of [...builds.keys()].slice(0, Math.max(0, builds.size - BUILDS_KEPT))) {
      builds.delete(oldest);
    }
    return held;
  };

  return {
    register: (url, scope) => {
      const key = createHash('sha256').update(url).digest('hex').slice(0, 32);
      if (scope === undefined) {
        pinned.delete(key);
        pinned.set(key, url);
        for (const oldest of [...pinned.keys()].slice(
          0,
          Math.max(0, pinned.size - PINNED_PICTURES),
        )) {
          pinned.delete(oldest);
        }
      } else {
        buildOf(scope).set(key, url);
      }
      return key;
    },
    urlOf: (key) => {
      const found = pinned.get(key);
      if (found !== undefined) {
        return found;
      }
      for (const held of builds.values()) {
        const url = held.get(key);
        if (url !== undefined) {
          return url;
        }
      }
      return undefined;
    },
    keep: (scope, keys) => {
      const held = buildOf(scope);
      const stay = new Set(keys);
      for (const key of [...held.keys()]) {
        if (!stay.has(key)) {
          held.delete(key);
        }
      }
    },
  };
}

/** The path the SPA loads a picture from: bare it is the original, `?w=256|768|1600` a preview. */
export const imagePath = (key: string): string => `/hub/images/${key}`;
