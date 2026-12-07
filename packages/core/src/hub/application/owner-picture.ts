import { writeCacheQuietly } from './cache-write.ts';
import { once } from './pool.ts';

import type { Cached, HubOwnerClient, OwnerPictureCache, StoredOwners } from './ports.ts';
import type { ThumbIndex } from './thumb-index.ts';
import type { Clock } from '../../system/index.ts';

/** How long an owner's picture address is trusted: a week. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** The most owners the address book keeps: when it grows past this, the oldest answers go first. */
const MAX_OWNERS = 500;

/** The one origin a relative address is read against, and the hosts a picture may come from. */
const HF_ORIGIN = 'https://huggingface.co';
const HF_HOST = /(^|\.)(huggingface\.co|hf\.co)$/;

/**
 * The address of an owner's own picture, or `undefined` when the answer is none: not a URL, not https on a Hugging Face host, or the
 * generated picture a user without one gets (`/avatars/<hash>.svg`), which counts as no picture.
 */
function ownPictureAddress(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw, HF_ORIGIN);
  } catch {
    return undefined;
  }
  const generated = url.pathname.startsWith('/avatars/') && url.pathname.endsWith('.svg');
  return url.protocol === 'https:' &&
    HF_HOST.test(url.hostname) &&
    url.username === '' &&
    url.password === '' &&
    !generated
    ? url.href
    : undefined;
}

/** What `GET /hub/owners/<name>/picture` is answered from. */
export interface OwnerPictures {
  /**
   * The key (`/hub/images/<key>`) of the owner's Hugging Face picture, or `null` when there is none. The organisation of that
   * name is asked first, then the user. The answer is kept for a week, and an owner Hugging Face cannot be asked about keeps
   * its kept answer, however old.
   * @throws {AppError} the client's error when Hugging Face cannot be asked and nothing is kept for the owner.
   */
  ownerKey(name: string, signal?: AbortSignal): Promise<string | null>;
}

/** What `makeOwnerPictures` needs. */
export interface OwnerPicturesDeps {
  client: HubOwnerClient;
  cache: OwnerPictureCache;
  index: ThumbIndex;
  clock: Clock;
  /** How long an answer is fresh; a week. */
  ttlMs?: number;
  /** The most owners kept; 500. */
  max?: number;
}

/** The newest `max` answers. */
const newest = (book: StoredOwners, max: number): StoredOwners =>
  Object.fromEntries(
    Object.entries(book)
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, max),
  );

/**
 * Builds the source of owners' pictures (the catalogs show the author's picture for an entry that has none): the address
 * of the picture of an organisation or a user, asked of Hugging Face once a week per owner and kept in the cache, then
 * registered in the picture index so the picture itself is fetched, thumbnailed and kept like every card picture.
 */
export function makeOwnerPictures(deps: OwnerPicturesDeps): OwnerPictures {
  const { client, cache, index, clock } = deps;
  const ttl = deps.ttlMs ?? WEEK_MS;
  const max = deps.max ?? MAX_OWNERS;
  const runs = new Map<string, Promise<string | null>>();
  let loaded: Promise<void> | undefined;
  let book: StoredOwners = {};

  const open = (): Promise<void> => {
    loaded ??= cache.read().then(
      (record) => {
        book = record?.data ?? {};
      },
      () => undefined,
    );
    return loaded;
  };

  /** The address Hugging Face gives the owner: the organisation's, else the user's; `null` for none. */
  const ask = async (name: string, signal: AbortSignal | undefined): Promise<string | null> => {
    const organisation = await client.avatar('organization', name, signal);
    const raw = organisation ?? (await client.avatar('user', name, signal));
    return raw === null ? null : (ownPictureAddress(raw) ?? null);
  };

  const remember = async (name: string, url: string | null): Promise<void> => {
    const at = clock.now().getTime();
    const record: Cached<StoredOwners> = {
      at,
      data: newest({ ...book, [name]: { at, url } }, max),
    };
    book = record.data;
    await writeCacheQuietly(() => cache.write(record));
  };

  const address = async (name: string, signal: AbortSignal | undefined): Promise<string | null> => {
    await open();
    const kept = book[name];
    if (kept !== undefined && clock.now().getTime() - kept.at < ttl) {
      return kept.url;
    }
    try {
      const url = await ask(name, signal);
      await remember(name, url);
      return url;
    } catch (error) {
      if (kept !== undefined) {
        return kept.url;
      }
      throw error;
    }
  };

  return {
    ownerKey: async (name, signal) => {
      const url = await once(runs, name, () => address(name, signal));
      return url === null ? null : index.register(url);
    },
  };
}
